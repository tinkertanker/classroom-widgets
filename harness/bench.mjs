#!/usr/bin/env node
// Teacher board rendering hunt: render counts, persistence work and frame stats per
// interaction, for boards of N widgets, under CPU throttle. Interleaves builds A/B.
//
//   node bench.mjs --build base=/tmp/cc-build-base --build proto=/tmp/hr-build-proto \
//     --n 1,10,30,60 --cpu 4 --runs 5 --scen tick,drag,resize,zoom,focus --heavy 0 --out /tmp/hr-x
//   node bench.mjs --build base=... --scen burst-questions,burst-poll,burst-links --students 200 --history 0
//
// Ports: static servers 4151+, session server 4500 (builds must bake VITE_SERVER_URL=http://localhost:4500).
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, extname, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { renderProbe } from './probe.mjs';

const repo = '/home/user/workspace/wt-click-cascade';
const require = createRequire(join(repo, 'packages/teacher/package.json'));
const { chromium } = require('playwright-core');
const { workspaceStorage, timerState, randomiserState, WidgetType, STORAGE_KEY, SEEN_LANDING_KEY } = await import(join(repo, 'packages/teacher/e2e/perf/fixtures.mjs'));
const { startServer, connect, join: joinSession, once } = await import(join(repo, 'packages/teacher/e2e/perf/liveSession.mjs'));

const args = process.argv.slice(2);
const opt = { builds: [], n: [1, 10, 30, 60], cpu: [4], runs: 5, scen: ['tick', 'drag', 'resize', 'zoom', 'focus'], heavy: 0, students: 200, history: 0, spreadMs: 2000, out: null, tickMs: 10000, port: 4501, running: false };
for (let i = 0; i < args.length; i++) {
  const a = args[i]; const v = () => args[++i];
  if (a === '--build') { const [name, dir] = v().split('='); opt.builds.push({ name, dir }); }
  else if (a === '--n') opt.n = v().split(',').map(Number);
  else if (a === '--cpu') opt.cpu = v().split(',').map(Number);
  else if (a === '--runs') opt.runs = Number(v());
  else if (a === '--scen') opt.scen = v().split(',');
  else if (a === '--heavy') opt.heavy = Number(v());
  else if (a === '--students') opt.students = Number(v());
  else if (a === '--history') opt.history = Number(v());
  else if (a === '--spread') opt.spreadMs = Number(v());
  else if (a === '--tick-ms') opt.tickMs = Number(v());
  else if (a === '--out') opt.out = v();
  else if (a === '--port') opt.port = Number(v());
  else if (a === '--running') opt.running = true;
  else throw new Error('unknown ' + a);
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };
function serve(dir, port) {
  const root = resolve(dir);
  const server = createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = join(root, p);
    if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) file = join(root, 'index.html');
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'cache-control': 'max-age=3600' });
    res.end(readFileSync(file));
  });
  return new Promise((ok) => server.listen(port, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${port}`, close: () => server.close() })));
}

const T0 = 1760000000000;
// Board of n widgets: index 0 a running Timer, index 1 Task Cue (drag/resize target),
// then a cycle of offline widgets. Grid of 8 columns so everything stays on the 3000x2000 board.
function board(n, { heavy = 0, extra = [] } = {}) {
  const cycle = [
    { type: WidgetType.RANDOMISER, size: { width: 350, height: 250 }, state: randomiserState(30) },
    { type: WidgetType.TIMER, size: { width: 300, height: 356 }, state: timerState({ seconds: 300 }) },
    { type: WidgetType.LIST, size: { width: 350, height: 240 }, state: { items: [], inputs: [], statuses: [] } },
    { type: WidgetType.TRAFFIC_LIGHT, size: { width: 200, height: 380 } },
    { type: WidgetType.TEXT_BANNER, size: { width: 350, height: 200 } },
    { type: WidgetType.TASK_CUE, size: { width: 350, height: 240 } },
  ];
  const widgets = [];
  for (let i = 0; i < n; i++) {
    let w;
    if (i === 0) w = { type: WidgetType.TIMER, size: { width: 300, height: 356 }, state: timerState({ seconds: 600, running: opt.running }) };
    else if (i === 1) w = { type: WidgetType.TASK_CUE, size: { width: 350, height: 240 } };
    else w = { ...cycle[(i - 2) % cycle.length] };
    w.position = { x: 10 + (i % 8) * 370, y: 10 + Math.floor(i / 8) * 250 };
    widgets.push(w);
  }
  // heavy: a Questions widget + Drop Box with `heavy` saved entries each (big persisted state)
  if (heavy) {
    const qs = Array.from({ length: heavy }, (_, k) => ({ id: `q${k}`, text: `Question ${k}: why does the light-dependent stage need water, and where does the oxygen come from?`, timestamp: T0 + k, studentId: `s${k}`, studentName: `Student ${k}`, answered: false }));
    const subs = Array.from({ length: heavy }, (_, k) => ({ id: `l${k}`, studentName: `Student ${k}`, content: `https://example.com/lesson/notes/${k}?ref=student-${k}&topic=photosynthesis-and-respiration`, isLink: true, timestamp: T0 + k }));
    widgets.push({ type: WidgetType.QUESTIONS, size: { width: 420, height: 500 }, position: { x: 2500, y: 1400 }, state: { questions: qs } });
    widgets.push({ type: WidgetType.LINK_SHARE, size: { width: 420, height: 500 }, position: { x: 2050, y: 1400 }, state: { submissions: subs, acceptMode: 'links' } });
  }
  widgets.push(...extra);
  const s = workspaceStorage(widgets);
  // workspaceStorage puts its own grid positions only when position missing; keep ours
  return s;
}

async function openBoard(browser, baseUrl, cpu, storage, extraLs = {}, slack = 0) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
  await context.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, body: '' }));
  await context.addInitScript(renderProbe);
  await context.addInitScript(([k, v, extra]) => {
    localStorage.setItem(k, v);
    localStorage.setItem('classroom-widgets:seen-landing', '1');
    for (const [a, b] of Object.entries(extra)) localStorage.setItem(a, b);
  }, [STORAGE_KEY, JSON.stringify(storage), extraLs]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  await page.goto(baseUrl + '/', { waitUntil: 'load' });
  const count = storage.workspaces['workspace-perf'].widgets.length - slack;
  try {
    await page.waitForFunction((c) => document.querySelectorAll('.widget-wrapper').length >= c && !document.body.textContent.includes('Loading widget...'), count, { timeout: 60000 });
  } catch (e) {
    await page.screenshot({ path: '/tmp/hr-fail.png' }).catch(() => {});
    console.error('load fail', count, await page.evaluate(() => [document.querySelectorAll('.widget-wrapper').length, document.body.innerText.slice(0, 300)]).catch(() => null), errors);
    throw e;
  }
  await page.waitForTimeout(1500);
  if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  await page.waitForTimeout(500);
  return { context, page, cdp, errors };
}

async function cdpm(cdp) {
  const { metrics } = await cdp.send('Performance.getMetrics');
  const m = Object.fromEntries(metrics.map((x) => [x.name, x.value]));
  return { taskMs: m.TaskDuration * 1000, scriptMs: m.ScriptDuration * 1000, layoutMs: m.LayoutDuration * 1000, styleMs: m.RecalcStyleDuration * 1000, layouts: m.LayoutCount, styles: m.RecalcStyleCount };
}

async function measure(page, cdp, action) {
  await page.evaluate(() => { window.__rp.reset(); window.__rp.frameStart(); });
  const before = await cdpm(cdp);
  const t0 = Date.now();
  await action();
  const wallMs = Date.now() - t0;
  const frames = await page.evaluate(() => window.__rp.frameStop());
  const after = await cdpm(cdp);
  const rp = await page.evaluate(() => window.__rp.snapshot());
  const d = Object.fromEntries(Object.keys(after).map((k) => [k, after[k] - before[k]]));
  return { wallMs, ...d, ...frames, ...rp };
}

// Point inside widget i's wrapper that starts a react-rnd drag (not a cancel target).
async function grabPoint(page, index) {
  return page.evaluate((i) => {
    const el = document.querySelectorAll('.widget-wrapper')[i];
    const r = el.getBoundingClientRect();
    for (let y = r.top + 6; y < r.bottom - 6; y += 8) for (let x = r.left + 10; x < r.right - 10; x += 12) {
      const hit = document.elementFromPoint(x, y);
      if (hit && el.contains(hit) && !hit.closest('.no-drag, button, input, textarea, select, a, .delete-button')) return { x, y, rect: { l: r.left, t: r.top, r: r.right, b: r.bottom } };
    }
    return null;
  }, index);
}

const SCEN = {
  async tick({ page, cdp }) {
    return measure(page, cdp, () => page.waitForTimeout(opt.tickMs));
  },
  async drag({ page, cdp, n }) {
    const idx = n > 1 ? 1 : 0;
    const g = await grabPoint(page, idx);
    if (!g) throw new Error('no grab point');
    return measure(page, cdp, async () => {
      await page.mouse.move(g.x, g.y);
      await page.mouse.down();
      for (let k = 1; k <= 60; k++) await page.mouse.move(g.x + k * 5, g.y + k * 3);
      await page.mouse.up();
      await page.waitForTimeout(600);
    });
  },
  async resize({ page, cdp, n }) {
    const idx = n > 1 ? 1 : 0;
    const r = await page.evaluate((i) => { const h = [...document.querySelectorAll('.widget-wrapper')[i].querySelectorAll('div')].filter((d) => d.style.cursor === 'col-resize').sort((p, q) => q.getBoundingClientRect().right - p.getBoundingClientRect().right)[0]; const b = h.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; }, idx);
    return measure(page, cdp, async () => {
      await page.mouse.move(r.x, r.y);
      await page.mouse.down();
      for (let k = 1; k <= 40; k++) await page.mouse.move(r.x + k * 4, r.y);
      await page.mouse.up();
      await page.waitForTimeout(600);
    });
  },
  async zoom({ page, cdp }) {
    return measure(page, cdp, async () => {
      await page.evaluate(() => new Promise((done) => {
        const c = document.querySelector('.board-scroll-container');
        let k = 0;
        const step = () => {
          const dy = k < 20 ? 8 : -8; // zoom out then in
          c.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, deltaY: dy, clientX: 600, clientY: 400, bubbles: true, cancelable: true }));
          if (++k < 40) requestAnimationFrame(step); else done();
        };
        requestAnimationFrame(step);
      }));
      await page.waitForTimeout(600);
    });
  },
  async focus({ page, cdp, n }) {
    // click 10 different widgets' grab points (bringToFront + focus)
    const pts = [];
    for (let i = 0; i < Math.min(n, 8); i++) { const g = await grabPoint(page, i); if (g) pts.push(g); }
    return measure(page, cdp, async () => {
      for (let k = 0; k < 10; k++) { const g = pts[k % pts.length]; await page.mouse.click(g.x, g.y); await page.waitForTimeout(50); }
      await page.waitForTimeout(600);
    });
  },
};

// ---- networked bursts
const ROOM = { questions: `${T0 + 900}-q`, links: `${T0 + 901}-l`, poll: `${T0 + 902}-p` };
async function hostLive(serverUrl, history) {
  const teacher = await connect(serverUrl);
  const { code, hostToken } = await teacher.timeout(5000).emitWithAck('session:create', {});
  for (const [roomType, widgetId] of [['questions', ROOM.questions], ['linkShare', ROOM.links], ['poll', ROOM.poll]]) {
    await teacher.timeout(5000).emitWithAck('session:createRoom', { sessionCode: code, roomType, widgetId });
  }
  teacher.emit('session:poll:update', { sessionCode: code, widgetId: ROOM.poll, pollData: { question: 'Which?', options: ['A', 'B', 'C', 'D'] } });
  for (const [roomType, widgetId] of [['questions', ROOM.questions], ['linkShare', ROOM.links], ['poll', ROOM.poll]]) {
    teacher.emit('session:updateWidgetState', { sessionCode: code, roomType, widgetId, isActive: true });
  }
  await new Promise((d) => setTimeout(d, 300));
  // history: preload questions + links via helper students (2 q + 3 links per socket burst)
  if (history) {
    const helpers = Math.ceil(history / 2);
    let asked = 0, links = 0;
    for (let s = 0; s < helpers; s += 25) {
      await Promise.all(Array.from({ length: Math.min(25, helpers - s) }, async (_, o) => {
        const { socket } = await joinSession(serverUrl, code, `H${s + o}`);
        for (let k = 0; k < 2 && asked < history; k++) { asked++; const w = once(socket, 'session:questions:submitted'); socket.emit('session:questions:submit', { sessionCode: code, widgetId: ROOM.questions, question: `History ${s + o}-${k}: why does the light-dependent stage need water?` }); await w; }
        for (let k = 0; k < 2 && links < history; k++) { links++; const w = once(socket, 'session:linkShare:submitted'); socket.emit('session:linkShare:submit', { sessionCode: code, widgetId: ROOM.links, content: `https://example.com/h/${s + o}-${k}?topic=photosynthesis` }); await w; }
        socket.disconnect();
      }));
    }
  }
  teacher.disconnect();
  return { code, hostToken };
}

async function burst(env, kind) {
  const { browser, baseUrl, cpu, serverUrl } = env;
  const host = await hostLive(serverUrl, opt.history);
  const storage = board(env.n, {
    extra: [
      { type: WidgetType.QUESTIONS, size: { width: 420, height: 500 }, position: { x: 1500, y: 40 } },
      { type: WidgetType.LINK_SHARE, size: { width: 420, height: 500 }, position: { x: 1950, y: 40 } },
      { type: 11, size: { width: 420, height: 500 }, position: { x: 2400, y: 40 } },
    ],
  });
  // pin the networked widgets' ids to the rooms
  const ws = storage.workspaces['workspace-perf'].widgets;
  ws[ws.length - 3].id = ROOM.questions; ws[ws.length - 2].id = ROOM.links; ws[ws.length - 1].id = ROOM.poll;
  storage.session = { code: host.code, createdAt: Date.now() };
  const s = await openBoard(browser, baseUrl, cpu, storage, { 'classroom-widgets:hostToken': host.hostToken, 'classroom-widgets:hostTokenCode': host.code }, 1);
  console.error('  burst board:', await s.page.evaluate(() => [document.querySelectorAll('.widget-wrapper').length, ['Questions', 'Poll', 'Drop Box', 'Which?'].map((t) => t + ':' + document.body.innerText.includes(t))]));
  const students = [];
  try {
    await s.page.waitForTimeout(1500);
    // joins (measured separately)
    const joinM = await measure(s.page, s.cdp, async () => {
      for (let i = 0; i < opt.students; i += 25) {
        const batch = await Promise.all(Array.from({ length: Math.min(25, opt.students - i) }, (_, o) => joinSession(serverUrl, host.code, `Burst ${i + o}`)));
        students.push(...batch.map((b) => b.socket));
      }
      await s.page.waitForTimeout(1500);
    });
    const gap = opt.spreadMs / students.length;
    const m = await measure(s.page, s.cdp, async () => {
      const acks = [];
      for (let i = 0; i < students.length; i++) {
        const sock = students[i];
        if (kind === 'questions') { acks.push(once(sock, 'session:questions:submitted', 30000)); sock.emit('session:questions:submit', { sessionCode: host.code, widgetId: ROOM.questions, question: `Burst question ${i}: what happens to the glucose afterwards?` }); }
        else if (kind === 'links') { acks.push(once(sock, 'session:linkShare:submitted', 30000)); sock.emit('session:linkShare:submit', { sessionCode: host.code, widgetId: ROOM.links, content: `https://example.com/burst/${i}?x=1` }); }
        else { acks.push(once(sock, 'session:poll:voteConfirmed', 30000)); sock.emit('session:poll:vote', { sessionCode: host.code, widgetId: ROOM.poll, optionIndex: i % 4 }); }
        await new Promise((d) => setTimeout(d, gap));
      }
      const replies = await Promise.all(acks);
      const failed = replies.filter((r) => !r?.success).length;
      if (failed) console.error(`  ${failed} ${kind} rejected e.g. ${JSON.stringify(replies.find((r) => !r?.success))}`);
      await s.page.waitForTimeout(1500);
    });
    const joinPrefixed = Object.fromEntries(Object.entries(joinM).filter(([k]) => ['commits', 'renders', 'scriptMs', 'taskMs', 'stringifyKB', 'stringifyMs', 'lsWrites', 'lsKB', 'longTaskMs'].includes(k)).map(([k, v]) => ['join_' + k, v]));
    return { ...m, ...joinPrefixed, errors: s.errors.length };
  } finally {
    for (const sock of students) sock.disconnect();
    await s.context.close();
  }
}
SCEN['burst-questions'] = (env) => burst(env, 'questions');
SCEN['burst-links'] = (env) => burst(env, 'links');
SCEN['burst-poll'] = (env) => burst(env, 'poll');

const median = (xs) => { const s = xs.filter((x) => typeof x === 'number' && isFinite(x)).sort((a, b) => a - b); if (!s.length) return null; const m = (s.length - 1) / 2; return (s[Math.floor(m)] + s[Math.ceil(m)]) / 2; };

const servers = [];
for (const [i, b] of opt.builds.entries()) servers.push({ ...b, ...(await serve(b.dir, opt.port + i)) });
const needServer = opt.scen.some((x) => x.startsWith('burst'));
const session = needServer ? await startServer({ port: 4500, corsOrigins: servers.flatMap((s) => [s.url, s.url.replace('127.0.0.1', 'localhost')]) }) : null;
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN || undefined });
const results = [];
try {
  for (let run = 0; run < opt.runs; run++) {
    const order = run % 2 ? [...servers].reverse() : servers;
    for (const cpu of opt.cpu) for (const n of opt.n) for (const scen of opt.scen) for (const b of order) {
      let r;
      try {
        if (scen.startsWith('burst')) r = await SCEN[scen]({ browser, baseUrl: b.url, cpu, n, serverUrl: 'http://localhost:4500' });
        else {
          const s = await openBoard(browser, b.url, cpu, board(n, { heavy: opt.heavy }));
          try { r = await SCEN[scen]({ ...s, n }); r.errors = s.errors.length; } finally { await s.context.close(); }
        }
      } catch (e) { console.error(`! ${b.name} ${scen} n${n} cpu${cpu}: ${e.message.split('\n')[0]}`); continue; }
      results.push({ build: b.name, scen, n, cpu, run, ...r });
      console.log(`run${run} cpu${cpu} n${n} ${scen} ${b.name}: commits=${r.commits} renders=${r.renders} scriptMs=${r.scriptMs.toFixed(0)} strKB=${r.stringifyKB.toFixed(0)} ls=${r.lsWrites} longMs=${r.longTaskMs.toFixed(0)} p95=${r.frameP95?.toFixed(0)} top=${r.top.slice(0, 4).map(([a, c]) => a + ':' + c).join(',')}`);
    }
  }
} finally {
  await browser.close();
  for (const s of servers) s.close();
  session?.stop();
}
const keys = ['wallMs', 'commits', 'renders', 'mounts', 'scriptMs', 'taskMs', 'layoutMs', 'styleMs', 'layouts', 'stringifyCalls', 'stringifyKB', 'stringifyMs', 'bigStringify', 'lsWrites', 'lsKB', 'longTasks', 'longTaskMs', 'frames', 'frameP50', 'frameP95', 'frameMax', 'framesOver50', 'join_commits', 'join_renders', 'join_scriptMs', 'join_stringifyKB', 'join_longTaskMs'];
const lines = [`# render hunt ${new Date().toISOString()}`, `opts: ${JSON.stringify({ ...opt, builds: opt.builds })}`, ''];
const groups = {};
for (const r of results) (groups[`${r.scen}|n${r.n}|cpu${r.cpu}`] ??= {})[r.build] ??= [], groups[`${r.scen}|n${r.n}|cpu${r.cpu}`][r.build].push(r);
for (const [g, byBuild] of Object.entries(groups)) {
  lines.push(`## ${g}`, `| metric | ${opt.builds.map((b) => b.name).join(' | ')} |`, `|---|${opt.builds.map(() => '---').join('|')}|`);
  for (const k of keys) {
    if (!Object.values(byBuild).some((rs) => rs.some((r) => k in r))) continue;
    lines.push(`| ${k} | ${opt.builds.map((b) => { const v = median((byBuild[b.name] || []).map((r) => r[k])); return v == null ? '–' : `${v.toFixed(v >= 100 ? 0 : 1)} [${(byBuild[b.name] || []).length}]`; }).join(' | ')} |`);
  }
  for (const b of opt.builds) {
    const first = (byBuild[b.name] || [])[0];
    if (first) lines.push(`| top renders (${b.name}, run0) | ${first.top.map(([a, c]) => `${a}:${c}`).join(', ')} |`);
  }
  lines.push('');
}
const md = lines.join('\n');
console.log(md);
if (opt.out) { mkdirSync(opt.out, { recursive: true }); writeFileSync(join(opt.out, 'raw.json'), JSON.stringify(results, null, 1)); writeFileSync(join(opt.out, 'summary.md'), md); }
