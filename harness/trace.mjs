#!/usr/bin/env node
// Chrome trace of a board for a window; aggregates renderer-main-thread time by event
// name (self time of top-level slices: Paint, UpdateLayoutTree, Layout, FunctionCall, ...).
//   node trace.mjs --build /tmp/cc-build-base --n 1 --cpu 4 --ms 5000 [--paused] [--bg lowpoly]
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, resolve } from 'node:path';
import { createRequire } from 'node:module';

const repo = '/home/user/workspace/wt-click-cascade';
const require = createRequire(join(repo, 'packages/teacher/package.json'));
const { chromium } = require('playwright-core');
const fx = await import(join(repo, 'packages/teacher/e2e/perf/fixtures.mjs'));
const a = process.argv.slice(2);
const get = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
const dir = get('--build', '/tmp/cc-build-base');
const n = Number(get('--n', '1'));
const cpu = Number(get('--cpu', '4'));
const ms = Number(get('--ms', '5000'));
const port = Number(get('--port', '4510'));
const bg = get('--bg', null);
const root = resolve(dir);
const server = createServer((req, res) => {
  let file = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(root, 'index.html');
  const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
  res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise((ok) => server.listen(port, '127.0.0.1', ok));
const W = fx.WidgetType;
const cycle = [
  { type: W.RANDOMISER, size: { width: 350, height: 250 }, state: fx.randomiserState(30) },
  { type: W.TIMER, size: { width: 300, height: 356 }, state: fx.timerState({ seconds: 300 }) },
  { type: W.LIST, size: { width: 350, height: 240 }, state: { items: [], inputs: [], statuses: [] } },
  { type: W.TRAFFIC_LIGHT, size: { width: 200, height: 380 } },
  { type: W.TEXT_BANNER, size: { width: 350, height: 200 } },
  { type: W.TASK_CUE, size: { width: 350, height: 240 } },
];
const widgets = [];
for (let i = 0; i < n; i++) {
  const w = i === 0 ? { type: W.TIMER, size: { width: 300, height: 356 }, state: fx.timerState({ seconds: 600, running: a.includes('--running') }) }
    : i === 1 ? { type: W.TASK_CUE, size: { width: 350, height: 240 } } : { ...cycle[(i - 2) % cycle.length] };
  w.position = { x: 10 + (i % 8) * 370, y: 10 + Math.floor(i / 8) * 250 };
  widgets.push(w);
}
const storage = fx.workspaceStorage(widgets);
if (bg) storage.workspaces['workspace-perf'].background = bg;
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
await context.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, body: '' }));
await context.addInitScript(([k, v]) => { localStorage.setItem(k, v); localStorage.setItem('classroom-widgets:seen-landing', '1'); }, [fx.STORAGE_KEY, JSON.stringify(storage)]);
const page = await context.newPage();
const cdp = await context.newCDPSession(page);
await page.goto(`http://127.0.0.1:${port}/`);
await page.waitForFunction((c) => document.querySelectorAll('.widget-wrapper').length >= c, n);
await page.waitForTimeout(2000);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
await page.waitForTimeout(300);
await browser.startTracing(page, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline'] });
const action = get('--action', 'idle');
const grab = (i) => page.evaluate((i) => { const el = document.querySelectorAll('.widget-wrapper')[i]; const r = el.getBoundingClientRect();
  for (let y = r.top + 6; y < r.bottom - 6; y += 8) for (let x = r.left + 10; x < r.right - 10; x += 12) { const h = document.elementFromPoint(x, y); if (h && el.contains(h) && !h.closest('.no-drag, button, input, textarea, select, a')) return { x, y }; } }, i);
if (action === 'idle') await page.waitForTimeout(ms);
else if (action === 'focus') { const pts = []; for (let i = 0; i < Math.min(n, 8); i++) { const g = await grab(i); if (g) pts.push(g); } for (let k = 0; k < 5; k++) { const g = pts[k % pts.length]; await page.mouse.click(g.x, g.y); await page.waitForTimeout(300); } }
else if (action === 'drag') { const g = await grab(n > 1 ? 1 : 0); await page.mouse.move(g.x, g.y); await page.mouse.down(); for (let k = 1; k <= 30; k++) await page.mouse.move(g.x + k * 5, g.y + k * 3); await page.mouse.up(); await page.waitForTimeout(300); }
else if (action === 'zoom') { await page.evaluate(() => new Promise((done) => { const c = document.querySelector('.board-scroll-container'); let k = 0; const step = () => { c.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, deltaY: k < 10 ? 8 : -8, clientX: 600, clientY: 400, bubbles: true, cancelable: true })); if (++k < 20) requestAnimationFrame(step); else done(); }; requestAnimationFrame(step); })); await page.waitForTimeout(300); }
const buf = await browser.stopTracing();
const events = JSON.parse(buf.toString()).traceEvents;
const main = events.find((e) => e.name === 'thread_name' && e.args?.name === 'CrRendererMain');
const tid = main?.tid; const pid = main?.pid;
const mine = events.filter((e) => e.tid === tid && e.pid === pid && e.ph === 'X' && e.dur);
const agg = {};
const top = mine.filter((e) => e.name === 'RunTask');
let busy = 0;
for (const t of top) busy += t.dur;
for (const e of mine) if (e.name !== 'RunTask') agg[e.name] = (agg[e.name] || 0) + e.dur;
console.log(`window ${ms}ms cpu${cpu} n${n}: main-thread RunTask total ${(busy / 1000).toFixed(0)} ms, tasks ${top.length}`);
const ult = mine.filter((e) => e.name === 'UpdateLayoutTree');
const elems = ult.reduce((s2, e) => s2 + (e.args?.elementCount || e.args?.data?.elementCount || 0), 0);
const lay = mine.filter((e) => e.name === 'Layout');
const dirty = lay.reduce((s2, e) => s2 + (e.args?.beginData?.dirtyObjects || 0), 0);
const paints = mine.filter((e) => e.name === 'Paint').length;
console.log(`STYLE recalcs=${ult.length} elementsRestyled=${elems} LAYOUT count=${lay.length} dirtyObjects=${dirty} paints=${paints}`);
for (const [k, v] of Object.entries(agg).sort((x, y) => y[1] - x[1]).slice(0, 14)) console.log(((v / 1000).toFixed(1)).padStart(9), 'ms', k, mine.filter((e) => e.name === k).length);
await browser.close();
server.close();
