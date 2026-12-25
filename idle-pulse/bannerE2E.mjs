#!/usr/bin/env node
// E2E of the session banner's Wi-Fi icon through connect -> drop -> reconnect,
// for each teacher build, with screenshots and icon animation state.
//
//   CHROME_BIN=... node bannerE2E.mjs --teacher base=/tmp/idle-pulse-base,fix=/tmp/idle-pulse-fix --out <dir>
//
// Builds are made with VITE_SERVER_URL=http://127.0.0.1:4550; this script
// rewrites that URL to its own static origin, which proxies socket.io to a
// server on 4590 and can drop and refuse connections. Ports: 4590 server,
// 4591+ static per build, 4595+ chrome.
import { spawn } from 'node:child_process';
import { createServer, request as httpRequest } from 'node:http';
import { connect as netConnect } from 'node:net';
import { existsSync, readFileSync, statSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { cdpConnect } from './cdp.mjs';
import { startServer, join as joinSession } from '../../../../packages/teacher/e2e/perf/liveSession.mjs';
import { workspaceStorage, timerState, STORAGE_KEY, SEEN_LANDING_KEY } from '../../../../packages/teacher/e2e/perf/fixtures.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const builds = args.teacher.split(',').map((spec) => spec.split('='));
const out = resolve(args.out || '/tmp/idle-pulse-e2e');
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json', '.woff2': 'font/woff2' };

function serve(port, dir) {
  const self = `http://127.0.0.1:${port}`;
  const state = { down: false, sockets: new Set() };
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path.startsWith('/socket.io/') || path.startsWith('/api/')) {
      if (state.down) { res.writeHead(503); res.end(); return; }
      const upstream = httpRequest({ host: '127.0.0.1', port: 4590, method: req.method, path: req.url, headers: req.headers }, (reply) => { res.writeHead(reply.statusCode, reply.headers); reply.pipe(res); });
      upstream.on('error', () => res.destroy());
      req.pipe(upstream);
      return;
    }
    let file = join(dir, path);
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(dir, 'index.html');
    let body = readFileSync(file);
    if (extname(file) === '.js') body = Buffer.from(body.toString().replaceAll('http://127.0.0.1:4550', self));
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  });
  server.on('upgrade', (request, socket, head) => {
    if (state.down) { socket.destroy(); return; }
    const upstream = netConnect(4590, '127.0.0.1', () => {
      const lines = [`${request.method} ${request.url} HTTP/${request.httpVersion}`];
      for (let i = 0; i < request.rawHeaders.length; i += 2) lines.push(`${request.rawHeaders[i]}: ${request.rawHeaders[i + 1]}`);
      upstream.write(`${lines.join('\r\n')}\r\n\r\n`);
      if (head.length) upstream.write(head);
      upstream.pipe(socket).pipe(upstream);
    });
    const pair = { socket, upstream };
    state.sockets.add(pair);
    const drop = () => { state.sockets.delete(pair); socket.destroy(); upstream.destroy(); };
    upstream.on('error', drop);
    socket.on('error', drop);
    socket.on('close', drop);
  });
  return new Promise((ok) => server.listen(port, '127.0.0.1', () => ok({
    url: self,
    close: () => server.close(),
    // Simulates the network going away: cut live sockets and refuse new ones.
    drop() { state.down = true; for (const { socket, upstream } of state.sockets) { socket.destroy(); upstream.destroy(); } state.sockets.clear(); },
    restore() { state.down = false; },
  })));
}

let debugPort = 4595;
async function launchChrome() {
  const port = debugPort++;
  const profile = `/tmp/idle-pulse-chrome-${port}`;
  rmSync(profile, { recursive: true, force: true });
  const proc = spawn(process.env.CHROME_BIN, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--window-size=1366,768', 'about:blank'], { stdio: 'ignore' });
  let ver;
  for (let i = 0; i < 80 && !ver; i++) {
    await sleep(150);
    ver = await fetch(`http://127.0.0.1:${port}/json/version`).then((r) => r.json()).catch(() => null);
  }
  const c = await cdpConnect(ver.webSocketDebuggerUrl);
  const { targetInfos } = await c.send('Target.getTargets');
  const { sessionId } = await c.send('Target.attachToTarget', { targetId: targetInfos.find((t) => t.type === 'page').targetId, flatten: true });
  const s = (method, params) => c.send(method, params, sessionId);
  const ev = async (expression) => {
    const r = await s('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400));
    return r.result.value;
  };
  return { s, ev, close() { c.close(); proc.kill('SIGKILL'); rmSync(profile, { recursive: true, force: true }); } };
}

// The banner's clickable island (its title names the state) and the icon inside it.
const ISLAND = `[...document.querySelectorAll('div[title]')].find(d => /Connected to server|Click to reconnect|Reconnecting to session|Session recovery paused/.test(d.title) && d.querySelector('svg'))`;
const ICON_STATE = `(() => { const island = ${ISLAND}; if (!island) return null; const icon = island.querySelector('svg').parentElement;
  const anims = icon.getAnimations().filter(a => a.animationName).map(a => ({ name: a.animationName, playState: a.playState, iterations: a.effect.getTiming().iterations, currentIteration: a.effect.getComputedTiming().currentIteration }));
  const islandAnims = island.getAnimations().filter(a => a.animationName).map(a => ({ name: a.animationName, playState: a.playState, iterations: a.effect.getTiming().iterations }));
  return { title: island.title, iconClass: icon.className, iconOpacity: getComputedStyle(icon).opacity, anims, islandAnims,
    running: document.getAnimations().filter(a => a.playState === 'running' && a.animationName).map(a => a.animationName) }; })()`;

async function waitFor(page, expr, ms = 60000) {
  for (const end = Date.now() + ms; Date.now() < end;) {
    if (await page.ev(expr).catch(() => false)) return;
    await sleep(150);
  }
  throw new Error(`timed out: ${expr}`);
}

async function shot(page, name) {
  const rect = await page.ev(`(() => { const r = (${ISLAND}).closest('.relative').parentElement.getBoundingClientRect(); return { x: Math.max(0, r.left - 16), y: Math.max(0, r.top - 12), width: Math.min(innerWidth, r.width + 32), height: r.height + 24 }; })()`);
  const { data } = await page.s('Page.captureScreenshot', { format: 'png', clip: { ...rect, scale: 2 } });
  writeFileSync(join(out, `${name}.png`), Buffer.from(data, 'base64'));
}

const server = await startServer({ port: 4590, corsOrigins: builds.map((_, i) => `http://127.0.0.1:${4591 + i}`) });
const report = {};
let failed = false;
try {
  for (const [i, [name, dir]] of builds.entries()) {
    const site = await serve(4591 + i, resolve(dir));
    const page = await launchChrome();
    const steps = [];
    const record = async (label, wait = 0) => { if (wait) await sleep(wait); const st = await page.ev(ICON_STATE); steps.push({ label, ...st }); await shot(page, `${name}-${label}`); console.log(name, label, JSON.stringify(st)); return st; };
    try {
      await page.s('Page.enable');
      await page.s('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 2, mobile: false });
      const storage = workspaceStorage([
        { type: 1, size: { width: 350, height: 415 }, position: { x: 40, y: 40 }, state: timerState({ seconds: 3600, running: false, now: Date.now() }) },
        { type: 11, size: { width: 450, height: 450 }, position: { x: 440, y: 40 } },
      ]);
      await page.s('Page.addScriptToEvaluateOnNewDocument', { source: `if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded','1'); localStorage.setItem(${JSON.stringify(SEEN_LANDING_KEY)}, '1'); localStorage.setItem(${JSON.stringify(STORAGE_KEY)}, ${JSON.stringify(JSON.stringify(storage))}); }` });
      await page.s('Page.navigate', { url: `${site.url}/` });
      await waitFor(page, `[...document.querySelectorAll('button')].some(b => /Start Poll/.test(b.textContent))`);
      await page.ev(`[...document.querySelectorAll('button')].find(b => /Start Poll/.test(b.textContent)).click()`);
      await waitFor(page, `!!(${ISLAND}) && (${ISLAND}).title === 'Connected to server'`);
      const code = await page.ev(`[...document.querySelectorAll('code')].find(c => /^[A-Z0-9]{6}$/.test(c.textContent.trim())).textContent.trim()`);
      const student = await joinSession(server.url, code, 'E2E student');
      await record('1-connected-1s', 1000);
      await record('2-connected-10s', 9000);
      await record('3-connected-30s', 20000);

      site.drop();
      await waitFor(page, `(${ISLAND})?.title !== 'Connected to server'`);
      await record('4-dropped', 1500);
      // Clicking the island while disconnected starts a manual reconnect attempt.
      await page.ev(`(${ISLAND}).click()`);
      const reconnecting = await record('5-reconnecting', 400);
      await record('6-reconnecting-2s', 1600);

      site.restore();
      await waitFor(page, `(${ISLAND})?.title === 'Connected to server'`);
      await record('7-reconnected-1s', 1000);
      const settled = await record('8-reconnected-10s', 9000);
      const stillSession = await page.ev(`[...document.querySelectorAll('code')].some(c => c.textContent.trim() === ${JSON.stringify(code)})`);
      steps.push({ label: 'session-code-still-shown', value: stillSession });
      // Assertions shared by both builds: reconnecting is animated, session survives.
      const ok = stillSession && reconnecting.anims.some((a) => a.name === 'pulse' && a.iterations === null || a.iterations === Infinity);
      steps.push({ label: 'checks-pass', value: ok, connectedIconAnimatingAfter10s: settled.anims.length > 0 });
      if (!ok) failed = true;
      student.socket.disconnect();
    } finally {
      page.close();
      site.close();
    }
    report[name] = steps;
  }
} finally {
  server.stop();
}
writeFileSync(join(out, 'steps.json'), JSON.stringify(report, null, 2));
process.exitCode = failed ? 1 : 0;
