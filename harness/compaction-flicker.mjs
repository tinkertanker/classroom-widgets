// Which widget is on top at the overlap in the frames right after a drag start that renumbers
// zIndex? Two overlapping widgets A, B; clicks A,B,A,B (on the PR this leaves A=2,B=3 = 2n-1,
// so the next raise renumbers to B=0,A=1), then press on A and sample elementFromPoint at the
// overlap every animation frame for 400 ms. node compaction-flicker.mjs <build> <port>
import { createRequire } from 'node:module';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
const wt = '/home/user/workspace/wt-click-cascade';
const require = createRequire(`${wt}/packages/teacher/package.json`);
const { chromium } = require('playwright-core');
const fx = await import(`${wt}/packages/teacher/e2e/perf/fixtures.mjs`);
const [root, port] = [process.argv[2], Number(process.argv[3])];
const srv = createServer((q, r) => { let f = root + new URL(q.url, 'http://x').pathname; if (!existsSync(f) || statSync(f).isDirectory()) f = root + '/index.html'; r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'text/html' }); r.end(readFileSync(f)); });
await new Promise((ok) => srv.listen(port, '127.0.0.1', ok));
const seed = fx.workspaceStorage([
  { type: fx.WidgetType.TASK_CUE, size: { width: 325, height: 325 }, position: { x: 40, y: 60 } },
  { type: fx.WidgetType.TEXT_BANNER, size: { width: 350, height: 200 }, position: { x: 240, y: 160 } }
]);
const b = await chromium.launch({ executablePath: process.env.CHROME_BIN });
const c = await b.newContext({ viewport: { width: 1366, height: 768 } });
await c.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, body: '' }));
await c.addInitScript(([k, v]) => { localStorage.setItem(k, v); localStorage.setItem('classroom-widgets:seen-landing', '1'); }, [fx.STORAGE_KEY, JSON.stringify(seed)]);
const p = await c.newPage();
await p.goto(`http://127.0.0.1:${port}/`);
await p.waitForFunction(() => document.querySelectorAll('.widget-wrapper').length === 2 && !document.body.textContent.includes('Loading widget...'));
await p.evaluate(() => [...document.querySelectorAll('.widget-wrapper')].sort((x, y) => x.getBoundingClientRect().left - y.getBoundingClientRect().left).forEach((el, i) => el.setAttribute('data-t', 'AB'[i])));
const overlap = await p.evaluate(() => { const a = document.querySelector('[data-t=A]').getBoundingClientRect(); const bb = document.querySelector('[data-t=B]').getBoundingClientRect(); return { x: (Math.max(a.left, bb.left) + Math.min(a.right, bb.right)) / 2, y: (Math.max(a.top, bb.top) + Math.min(a.bottom, bb.bottom)) / 2 }; });
const grab = (t) => p.evaluate(([t, o]) => { const el = document.querySelector(`[data-t=${t}]`); const r = el.getBoundingClientRect(); for (let y = r.top + 6; y < r.bottom - 6; y += 6) for (let x = r.left + 6; x < r.right - 6; x += 8) { if (Math.abs(x - o.x) < 120 && Math.abs(y - o.y) < 90) continue; const h = document.elementFromPoint(x, y); if (h && el.contains(h) && !h.closest('.no-drag, button, input, textarea, select, a')) return { x, y }; } }, [t, overlap]);
const z = () => p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.widget-wrapper')].map((el) => [el.dataset.t, el.style.zIndex])));
const clicks = [];
for (const t of ['A', 'B', 'A', 'B']) { const g = await grab(t); await p.mouse.click(g.x, g.y); await p.waitForTimeout(400); clicks.push(`${t}->${JSON.stringify(await z())}`); }
const gA = await grab('A');
// start sampling, then press on A (drag start raises A)
await p.evaluate((o) => { window.__s = []; window.__press = null; document.addEventListener('mousedown', () => { window.__press = performance.now(); }, { capture: true, once: true }); const t0 = performance.now(); const tick = (now) => { const top = document.elementFromPoint(o.x, o.y)?.closest('.widget-wrapper')?.dataset.t; window.__s.push({ top, afterPress: window.__press !== null && now > window.__press }); if (performance.now() - t0 < 400) requestAnimationFrame(tick); }; requestAnimationFrame(tick); }, overlap);
await p.mouse.move(gA.x, gA.y); await p.mouse.down();
await p.waitForTimeout(500);
const samples = await p.evaluate(() => window.__s);
const zAfter = await z();
await p.mouse.up();
// frames rendered after the press in which B (not the pressed widget A) is on top at the overlap
const after = samples.filter((s) => s.afterPress);
const bAfter = after.filter((s) => s.top === 'B').length;
console.log(JSON.stringify({ build: root.split('/').pop(), clicks, zAfterPress: zAfter, framesAfterPress: after.length, framesBOnTopAfterPress: bAfter, finalTop: samples.at(-1).top, sequence: samples.map((s) => (s.afterPress ? '' : '.') + (s.top ?? '-')).join('') }));
await b.close(); srv.close();
process.exit(after.length > 5 && bAfter === 0 && samples.at(-1).top === 'A' ? 0 : 1);
