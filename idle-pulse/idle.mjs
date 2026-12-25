#!/usr/bin/env node
// Idle/background cost of the teacher board and the student page.
// Raw CDP (not Playwright: Playwright's attach keeps background tabs
// "visible", so hidden-tab throttling never happens under it).
//
//   CHROME_BIN=... node idle.mjs --teacher /tmp/bg-teacher-build --student /tmp/bg-student-build \
//     --boards typical,timer-running --cpu 1,4 --vis visible,hidden --window 60000 --runs 1
//
// Teacher builds must be built with VITE_SERVER_URL=http://127.0.0.1:4550.
// Ports: server 4550, static 4552 (+ index), chrome debugging 4560+.
import { spawn } from 'node:child_process';
import { createServer, request as httpRequest } from 'node:http';
import { connect as netConnect } from 'node:net';
import { existsSync, readFileSync, statSync, rmSync, appendFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { cdpConnect } from './cdp.mjs';
import { startServer, processCpuMs, join as joinSession, once } from '../../../../packages/teacher/e2e/perf/liveSession.mjs';
import { workspaceStorage, timerState, STORAGE_KEY, SEEN_LANDING_KEY } from '../../../../packages/teacher/e2e/perf/fixtures.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const builds = (args.teacher || '/tmp/bg-teacher-build').split(',').map((spec) => spec.includes('=') ? spec.split('=') : [spec.split('/').pop(), spec]);
const studentBuild = args.student || '/tmp/bg-student-build';
const boards = (args.boards || 'typical').split(',');
const cpus = (args.cpu || '1').split(',').map(Number);
const visModes = (args.vis || 'visible').split(',');
const windowMs = Number(args.window || 60000);
const runs = Number(args.runs || 1);
const students = Number(args.students || 30);
const out = args.out || '/tmp/bg-idle.jsonl';
const CHROME = process.env.CHROME_BIN;
// --cssfile x.json: { variantName: 'css injected into the board' } for diagnosis variants.
const injectCss = args.cssfile ? JSON.parse(readFileSync(args.cssfile, 'utf8')) : {};

// ------------------------------------------------------------ static server
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2' };
function serve(port, routes) {
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    // The student app talks to its own origin (/socket.io/, /api/), as on go.tk.sg.
    if (path.startsWith('/socket.io/') || path.startsWith('/api/')) {
      const upstream = httpRequest({ host: '127.0.0.1', port: 4550, method: req.method, path: req.url, headers: req.headers }, (reply) => { res.writeHead(reply.statusCode, reply.headers); reply.pipe(res); });
      upstream.on('error', () => res.destroy());
      req.pipe(upstream);
      return;
    }
    const [prefix, dir] = routes.find(([p]) => path.startsWith(p));
    let file = join(dir, path.slice(prefix.length));
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(dir, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(readFileSync(file));
  });
  server.on('upgrade', (request, socket, head) => {
    const upstream = netConnect(4550, '127.0.0.1', () => {
      const lines = [`${request.method} ${request.url} HTTP/${request.httpVersion}`];
      for (let i = 0; i < request.rawHeaders.length; i += 2) lines.push(`${request.rawHeaders[i]}: ${request.rawHeaders[i + 1]}`);
      upstream.write(`${lines.join('\r\n')}\r\n\r\n`);
      if (head.length) upstream.write(head);
      upstream.pipe(socket).pipe(upstream);
    });
    upstream.on('error', () => socket.destroy());
    socket.on('error', () => upstream.destroy());
  });
  return new Promise((ok) => server.listen(port, '127.0.0.1', () => ok(server)));
}

// ------------------------------------------------------------ in-page wakeup counter
function wakeupProbe() {
  const counts = {};
  window.__wake = { counts, reset() { for (const k of Object.keys(counts)) delete counts[k]; } };
  const site = () => {
    const lines = (new Error().stack || '').split('\n').slice(3, 6);
    const app = lines.find((l) => !/node_modules|vendor-react|scheduler/.test(l)) || lines[0] || '';
    const m = app.match(/\/assets\/([^:)]+):(\d+):(\d+)/);
    return m ? `${m[1]}:${m[2]}:${m[3]}` : app.trim().slice(0, 80);
  };
  const bump = (k) => { counts[k] = (counts[k] || 0) + 1; };
  const wrap = (name, getKey) => {
    const orig = window[name];
    window[name] = function (cb, ...rest) {
      if (typeof cb !== 'function') return orig.call(this, cb, ...rest);
      const key = `${name} ${getKey(rest)} @${site()}`;
      return orig.call(this, function (...a) { bump(key); return cb.apply(this, a); }, ...rest);
    };
  };
  wrap('setTimeout', (r) => (r[0] | 0) >= 1000 ? '>=1s' : (r[0] | 0) >= 100 ? '100ms-1s' : '<100ms');
  wrap('setInterval', (r) => `${r[0] | 0}ms`);
  wrap('requestAnimationFrame', () => '');
  if (window.requestIdleCallback) wrap('requestIdleCallback', () => '');
  // MessageChannel posts (React scheduler) are counted separately.
  const origPost = MessagePort.prototype.postMessage;
  MessagePort.prototype.postMessage = function (...a) { bump('MessagePort.postMessage'); return origPost.apply(this, a); };
}

// ------------------------------------------------------------ chrome
let debugPort = 4560;
async function launchChrome() {
  const port = debugPort++;
  if (debugPort > 4589) debugPort = 4560;
  const profile = `/tmp/bg-chrome-${port}`;
  rmSync(profile, { recursive: true, force: true });
  const proc = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--window-size=1366,768', 'about:blank'], { stdio: 'ignore' });
  let ver;
  for (let i = 0; i < 80 && !ver; i++) {
    await new Promise((r) => setTimeout(r, 150));
    ver = await fetch(`http://127.0.0.1:${port}/json/version`).then((r) => r.json()).catch(() => null);
  }
  const c = await cdpConnect(ver.webSocketDebuggerUrl);
  const { targetInfos } = await c.send('Target.getTargets');
  const target = targetInfos.find((t) => t.type === 'page');
  const { sessionId } = await c.send('Target.attachToTarget', { targetId: target.targetId, flatten: true });
  const s = (method, params) => c.send(method, params, sessionId);
  const ev = async (expression) => {
    const r = await s('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400));
    return r.result.value;
  };
  const processCpu = async () => {
    const { processInfo } = await c.send('SystemInfo.getProcessInfo');
    const by = {};
    for (const p of processInfo) by[p.type] = (by[p.type] || 0) + p.cpuTime * 1000;
    return by;
  };
  return { c, s, ev, processCpu, close() { c.close(); proc.kill('SIGKILL'); rmSync(profile, { recursive: true, force: true }); } };
}

const METRICS = ['TaskDuration', 'ScriptDuration', 'LayoutDuration', 'RecalcStyleDuration', 'LayoutCount', 'RecalcStyleCount'];
async function metrics(page) {
  const { metrics: m } = await page.s('Performance.getMetrics');
  return Object.fromEntries(m.filter((x) => METRICS.includes(x.name)).map((x) => [x.name, x.name.endsWith('Duration') ? x.value * 1000 : x.value]));
}

// Measures `windowMs` on `page` and returns per-second rates.
async function measureWindow(page, { vis, cpu, serverPid }) {
  await page.s('Emulation.setCPUThrottlingRate', { rate: cpu });
  let hiddenTab = null;
  if (vis === 'hidden') {
    hiddenTab = await page.c.send('Target.createTarget', { url: 'about:blank', newWindow: false });
    await new Promise((r) => setTimeout(r, 1000));
    const state = await page.ev('document.visibilityState');
    if (state !== 'hidden') throw new Error(`expected hidden, got ${state}`);
  }
  await page.ev('window.__wake.reset()');
  const traceCounts = {};
  let traceDone = null;
  if (args.trace) {
    page.c.on((msg) => {
      if (msg.method === 'Tracing.dataCollected') for (const e of msg.params.value) if (/^(DrawFrame|Display::DrawAndSwap|BeginFrame|Commit|Paint|RasterTask|AnimationFrame|PipelineReporter)$/.test(e.name) && e.ph !== 'E') traceCounts[e.name] = (traceCounts[e.name] || 0) + 1;
      if (msg.method === 'Tracing.tracingComplete') traceDone?.();
    });
    await page.c.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['devtools.timeline', 'disabled-by-default-devtools.timeline.frame', 'viz', 'cc', 'benchmark'] } });
  }
  const m0 = await metrics(page);
  const p0 = await page.processCpu();
  const s0 = processCpuMs(serverPid);
  const t0 = performance.now();
  await new Promise((r) => setTimeout(r, windowMs));
  const secs = (performance.now() - t0) / 1000;
  const m1 = await metrics(page);
  const p1 = await page.processCpu();
  const s1 = processCpuMs(serverPid);
  const wake = await page.ev('JSON.stringify(window.__wake.counts)').then(JSON.parse);
  if (args.trace) {
    await new Promise((ok) => { traceDone = ok; page.c.send('Tracing.end'); });
  }
  if (hiddenTab) {
    await page.c.send('Target.closeTarget', { targetId: hiddenTab.targetId });
    await new Promise((r) => setTimeout(r, 500));
  }
  await page.s('Emulation.setCPUThrottlingRate', { rate: 1 });
  const rate = (a, b) => (b - a) / secs;
  const r = { secs };
  for (const k of METRICS) r[`${k}/s`] = rate(m0[k], m1[k]);
  for (const k of Object.keys(p1)) r[`cpu_${k}_ms/s`] = rate(p0[k] || 0, p1[k]);
  r['cpu_total_ms/s'] = Object.keys(p1).reduce((sum, k) => sum + rate(p0[k] || 0, p1[k]), 0);
  r['server_cpu_ms/s'] = rate(s0, s1);
  const total = Object.values(wake).reduce((a, b) => a + b, 0);
  r['wakeups/s'] = total / secs;
  r.anims = await page.ev(`document.getAnimations().filter(a => a.playState === 'running').map(a => (a.animationName || a.constructor.name) + ' on ' + (a.effect?.target?.tagName || '') + '.' + String(a.effect?.target?.className?.baseVal ?? a.effect?.target?.className ?? '').slice(0, 60))`);
  if (args.trace) for (const [k, v] of Object.entries(traceCounts)) r[`trace_${k}/s`] = v / secs;
  r.wakeTop = Object.entries(wake).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${(v / secs).toFixed(2)}/s ${k}`);
  return r;
}

// ------------------------------------------------------------ boards
const SCENE = { typical: 'lowpoly', 'timer-running': 'lowpoly', scene: 'coast', 'scene-timer': 'coast', empty: 'lowpoly' };
function boardStorage(board) {
  const widgets = board === 'empty' ? [] : [
    { type: 1, size: { width: 350, height: 415 }, position: { x: 40, y: 40 }, state: timerState({ seconds: 3600, running: board.includes('timer'), now: Date.now() }) },
    { type: 11, size: { width: 450, height: 450 }, position: { x: 440, y: 40 } },
  ];
  const storage = workspaceStorage(widgets);
  storage.workspaces['workspace-perf'].background = SCENE[board];
  return storage;
}

async function openTeacher(siteUrl, board, css) {
  const page = await launchChrome();
  await page.s('Page.enable');
  await page.s('Performance.enable');
  await page.s('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  const seed = `(() => { if (location.pathname.startsWith('/student')) return; if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded','1'); localStorage.setItem(${JSON.stringify(SEEN_LANDING_KEY)}, '1'); localStorage.setItem(${JSON.stringify(STORAGE_KEY)}, ${JSON.stringify(JSON.stringify(boardStorage(board)))}); } })();`;
  await page.s('Page.addScriptToEvaluateOnNewDocument', { source: seed });
  await page.s('Page.addScriptToEvaluateOnNewDocument', { source: `(${wakeupProbe})()` });
  if (css) await page.s('Page.addScriptToEvaluateOnNewDocument', { source: `document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = ${JSON.stringify(css)}; document.head.append(s); });` });
  await page.s('Page.navigate', { url: `${siteUrl}/` });
  const waitFor = async (expr, ms = 120000) => {
    for (const end = Date.now() + ms; Date.now() < end;) {
      if (await page.ev(expr).catch(() => false)) return;
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error(`timed out: ${expr}`);
  };
  await waitFor(`!!document.querySelector('button[title^="More widgets"]')`);
  let code = null;
  if (board !== 'empty') {
    await waitFor(`[...document.querySelectorAll('button')].some(b => /Start Poll/.test(b.textContent))`);
    await page.ev(`[...document.querySelectorAll('button')].find(b => /Start Poll/.test(b.textContent)).click()`);
    await waitFor(`[...document.querySelectorAll('code')].some(c => /^[A-Z0-9]{6}$/.test(c.textContent.trim()))`);
    code = await page.ev(`[...document.querySelectorAll('code')].find(c => /^[A-Z0-9]{6}$/.test(c.textContent.trim())).textContent.trim()`);
  }
  return { page, code };
}

async function joinStudents(serverUrl, code, n) {
  const sockets = [];
  for (let i = 0; i < n; i++) {
    const { socket } = await joinSession(serverUrl, code, `Idle ${i}`);
    sockets.push(socket);
  }
  return sockets;
}

// ------------------------------------------------------------ main
const server = await startServer({ port: 4550, corsOrigins: [0, 1, 2, 3, 4, 5].map((i) => `http://127.0.0.1:${4552 + i}`) });
const sites = [];
for (const [i, [name, dir]] of builds.entries()) {
  const port = 4552 + i;
  sites.push({ name, url: `http://127.0.0.1:${port}`, server: await serve(port, [['/student', resolve(studentBuild)], ['/', resolve(dir)]]) });
}
const log = (row) => { appendFileSync(out, JSON.stringify(row) + '\n'); console.log(JSON.stringify(row)); };
try {
  const mode = args.mode || 'teacher';
  for (let run = 0; run < runs; run++) {
    for (const board of boards) {
      const order = run % 2 ? [...sites].reverse() : sites;
      for (const site of order) {
        if (mode === 'teacher') {
          // The shared orb is overloaded at times; retry a page that fails to load once.
          const { page, code } = await openTeacher(site.url, board, injectCss[site.name]).catch((error) => { console.error(`retrying ${site.name}: ${error.message}`); return openTeacher(site.url, board, injectCss[site.name]); });
          const sockets = code ? await joinStudents(server.url, code, students) : [];
          await new Promise((r) => setTimeout(r, Number(args.settle || 3000)));
          try {
            for (const cpu of cpus) for (const vis of visModes) {
              const r = await measureWindow(page, { vis, cpu, serverPid: server.pid });
              log({ app: 'teacher', build: site.name, board, cpu, vis, run, ...r });
            }
          } finally {
            for (const s of sockets) s.disconnect();
            page.close();
          }
        } else {
          // student idling in a session hosted by a real teacher board
          const { page: teacher, code } = await openTeacher(site.url, board);
          const student = await launchChrome();
          await student.s('Page.enable');
          await student.s('Performance.enable');
          await student.s('Emulation.setDeviceMetricsOverride', { width: 412, height: 860, deviceScaleFactor: 1, mobile: true });
          await student.s('Page.addScriptToEvaluateOnNewDocument', { source: `(${wakeupProbe})()` });
          await student.s('Page.navigate', { url: `${site.url}/student/?code=${code}` });
          for (let i = 0; i < 100 && !(await student.ev(`!!document.querySelector('#name')`).catch(() => false)); i++) await new Promise((r) => setTimeout(r, 200));
          await student.ev(`(() => { const set = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); }; set(document.querySelector('#name'), 'Idle Student'); set(document.querySelector('#code'), ${JSON.stringify(code)}); })()`);
          await new Promise((r) => setTimeout(r, 300));
          await student.ev(`[...document.querySelectorAll('button')].find(b => /Join Session/.test(b.textContent)).click()`);
          await new Promise((r) => setTimeout(r, 4000));
          const joined = await student.ev(`document.body.innerText.slice(0, 200)`);
          try {
            for (const cpu of cpus) for (const vis of visModes) {
              const r = await measureWindow(student, { vis, cpu, serverPid: server.pid });
              log({ app: 'student', build: site.name, board, cpu, vis, run, joinedText: joined.replace(/\s+/g, ' ').slice(0, 80), ...r });
            }
          } finally {
            student.close();
            teacher.close();
          }
        }
      }
    }
  }
} finally {
  server.stop();
  for (const site of sites) site.server.close();
}
