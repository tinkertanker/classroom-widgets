// E2E behaviour check for the click-cascade fix, comparable across builds (widgets are
// tagged by element, not DOM index, because master reorders the DOM on every click).
// node zorder-check.mjs <buildDir> <port> <label> <evidenceDir>
// Checks: z-order follows clicks; drag moves; resize resizes; no text selected by a drag;
// stacking + drag position survive reload; zIndex stays bounded after many clicks.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, readFileSync, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
const wt = '/home/user/workspace/wt-click-cascade';
const require = createRequire(`${wt}/packages/teacher/package.json`);
const { chromium } = require('playwright-core');
const fx = await import(`${wt}/packages/teacher/e2e/perf/fixtures.mjs`);
const [root, port, label, evid] = [process.argv[2], Number(process.argv[3]), process.argv[4], process.argv[5]];
mkdirSync(evid, { recursive: true });
const srv = createServer((q, r) => { let f = root + new URL(q.url, 'http://x').pathname; if (!existsSync(f) || statSync(f).isDirectory()) f = root + '/index.html'; r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'text/html' }); r.end(readFileSync(f)); });
await new Promise((ok) => srv.listen(port, '127.0.0.1', ok));
// Three overlapping widgets A, B, C (C on top initially)
const seed = fx.workspaceStorage([
  { type: 3, size: { width: 350, height: 240 }, position: { x: 40, y: 40 } },
  { type: 7, size: { width: 350, height: 200 }, position: { x: 140, y: 100 } },
  { type: 3, size: { width: 350, height: 240 }, position: { x: 240, y: 160 } }
]);
const b = await chromium.launch({ executablePath: process.env.CHROME_BIN });
const c = await b.newContext({ viewport: { width: 1366, height: 768 } });
await c.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, body: '' }));
await c.addInitScript(([k, v]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } localStorage.setItem('classroom-widgets:seen-landing', '1'); }, [fx.STORAGE_KEY, JSON.stringify(seed)]);
const p = await c.newPage();
const log = [];
let failures = 0;
const check = (name, ok, detail) => { log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`); if (!ok) failures++; };
const ready = () => p.waitForFunction(() => document.querySelectorAll('.widget-wrapper').length === 3 && !document.body.textContent.includes('Loading widget...'));
const tag = () => p.evaluate(() => {
  const byX = [...document.querySelectorAll('.widget-wrapper')].sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
  byX.forEach((el, i) => el.setAttribute('data-t', 'ABC'[i]));
});
await p.goto(`http://127.0.0.1:${port}/`);
await ready(); await tag();
const overlap = await p.evaluate(() => { const r = document.querySelector('[data-t=C]').getBoundingClientRect(); return { x: r.left + 40, y: r.top + 40 }; });
const topAt = (pt) => p.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('.widget-wrapper')?.getAttribute('data-t') ?? null, pt);
const grab = (t) => p.evaluate((t) => { const el = document.querySelector(`[data-t=${t}]`); const r = el.getBoundingClientRect(); for (let y = r.top + 6; y < r.bottom - 6; y += 6) for (let x = r.left + 6; x < r.right - 6; x += 8) { const h = document.elementFromPoint(x, y); if (h && el.contains(h) && !h.closest('.no-drag, button, input, textarea, select, a')) return { x, y }; } }, t);
const zOf = () => p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.widget-wrapper')].map((el) => [el.getAttribute('data-t'), Number(el.style.zIndex)])));
check('initial top is C', (await topAt(overlap)) === 'C');
for (const t of ['A', 'B', 'A', 'C', 'B']) {
  const g = await grab(t); await p.mouse.click(g.x, g.y); await p.waitForTimeout(250);
  check(`click ${t} brings it to front`, (await topAt(overlap)) === t, JSON.stringify(await zOf()));
}
const z1 = await zOf();
check('full stacking order B > C > A', z1.B > z1.C && z1.C > z1.A, JSON.stringify(z1));
await p.screenshot({ path: `${evid}/${label}-1-after-clicks.png` });
for (let i = 0; i < 30; i++) { const t = 'ABC'[i % 3]; const g = await grab(t); await p.mouse.click(g.x, g.y); }
await p.waitForTimeout(300);
const z2 = await zOf();
check('30 more clicks: last clicked (C) on top, B > A', (await topAt(overlap)) === 'C' && z2.B > z2.A, JSON.stringify(z2));
check('zIndex bounded (<= 100 + 2n)', Math.max(...Object.values(z2)) <= 106, JSON.stringify(z2));
const gA = await grab('A');
const before = await p.evaluate(() => document.querySelector('[data-t=A]').getBoundingClientRect().left);
await p.mouse.move(gA.x, gA.y); await p.mouse.down();
for (let k = 1; k <= 25; k++) await p.mouse.move(gA.x + k * 16, gA.y + k * 12);
const selDuring = await p.evaluate(() => window.getSelection().toString().length);
const dragState = await p.evaluate(() => ({ body: document.body.className, a: document.querySelector('[data-t=A] .widget-surface').className.includes('select-none') }));
await p.mouse.up(); await p.waitForTimeout(500);
const after = await p.evaluate(() => document.querySelector('[data-t=A]').getBoundingClientRect().left);
check('drag moves A', after - before > 300, `${before} -> ${after}`);
check('drag selects no text', selDuring === 0, `selected chars during drag=${selDuring}`);
check('dragged widget on top', (await topAt(await grab('A'))) === 'A');
log.push(`info during drag: body class="${dragState.body}", dragged widget-surface has select-none=${dragState.a}`);
// Resize B (Text Banner; Task Cue has a fixed size) from its bottom-right handle
{ const g = await grab('B'); await p.mouse.click(g.x, g.y); await p.waitForTimeout(250); }
const rc = await p.evaluate(() => {
  const el = document.querySelector('[data-t=B]');
  const h = [...el.querySelectorAll('div')].find((d) => d.style.cursor === 'se-resize');
  const hr = h.getBoundingClientRect();
  return { x: hr.left + hr.width / 2, y: hr.top + hr.height / 2, w: el.getBoundingClientRect().width };
});
await p.mouse.move(rc.x, rc.y); await p.mouse.down(); for (let k = 1; k <= 10; k++) await p.mouse.move(rc.x + k * 8, rc.y + k * 6); await p.mouse.up(); await p.waitForTimeout(400);
const w2 = await p.evaluate(() => document.querySelector('[data-t=B]').getBoundingClientRect().width);
check('resize grows B', w2 - rc.w > 50, `${rc.w} -> ${w2}`);
await p.screenshot({ path: `${evid}/${label}-2-after-drag-resize.png` });
const zBefore = await zOf();
const posBefore = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.widget-wrapper')].map((el) => [el.getAttribute('data-t'), el.style.transform + ' ' + el.style.width])));
await p.waitForTimeout(800);
await p.reload(); await ready();
await p.evaluate((pos) => { for (const el of document.querySelectorAll('.widget-wrapper')) { const key = el.style.transform + ' ' + el.style.width; const t = Object.keys(pos).find((k) => pos[k] === key); if (t) el.setAttribute('data-t', t); } }, posBefore);
const zAfter = await zOf();
const order = (z) => Object.keys(z).sort((a, b) => z[a] - z[b]).join('');
check('positions/sizes survive reload', ['A', 'B', 'C'].every((t) => zAfter[t] !== undefined), JSON.stringify(posBefore));
check('stacking order survives reload', order(zBefore) === order(zAfter), `${order(zBefore)} vs ${order(zAfter)}`);
await p.screenshot({ path: `${evid}/${label}-3-after-reload.png` });
log.push(`failures=${failures}`);
writeFileSync(`${evid}/${label}-zorder.log`, log.join('\n') + '\n');
console.log(log.join('\n'));
await b.close(); srv.close();
process.exit(failures ? 1 : 0);
