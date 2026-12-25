// Order parity: after the same click/drag sequence, does a build expose the same widget
// order to every consumer as master? Records per step:
//   inv    desktop dashboards' inventory id order (what macOS/Windows/Linux "arrange" use)
//   saved  persisted workspace widgets order (persistence, voice context, column layout input)
//   stack  canvas stacking order (computed z-index, ties by DOM order)
//   voice  voice "first Timer" target (first TIMER in array order; voice reads the array)
// and at the end the column-layout DOM order after narrowing the window.
// node order-parity.mjs <buildDir> <port> <seed: plain|messy> <outJson>
import { createRequire } from 'node:module';
import { readFileSync, existsSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
const wt = '/home/user/workspace/wt-click-cascade';
const require = createRequire(`${wt}/packages/teacher/package.json`);
const { chromium } = require('playwright-core');
const fx = await import(`${wt}/packages/teacher/e2e/perf/fixtures.mjs`);
const [root, port, seedKind, out] = [process.argv[2], Number(process.argv[3]), process.argv[4], process.argv[5]];
const srv = createServer((q, r) => { let f = root + new URL(q.url, 'http://x').pathname; if (!existsSync(f) || statSync(f).isDirectory()) f = root + '/index.html'; r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'text/html' }); r.end(readFileSync(f)); });
await new Promise((ok) => srv.listen(port, '127.0.0.1', ok));
const W = fx.WidgetType;
const types = [W.TIMER, W.TASK_CUE, W.TEXT_BANNER, W.TIMER, W.TRAFFIC_LIGHT, W.LIST, W.RANDOMISER];
const seed = fx.workspaceStorage(types.map((type, i) => ({
  type,
  size: { width: 300, height: 240 },
  position: { x: 20 + (i % 4) * 330, y: 20 + Math.floor(i / 4) * 280 },
  state: type === W.TIMER ? fx.timerState({ seconds: 60 * (i + 1) }) : undefined
})));
const ws = seed.workspaces[seed.currentWorkspaceId];
// messy: ties and out-of-order zIndexes, as older persisted workspaces can hold
if (seedKind === 'messy') [3, 3, 1, 7, 2, 7, 0].forEach((z, i) => { ws.widgets[i].zIndex = z; });
const ids = ws.widgets.map((w) => w.id);
const typeOf = Object.fromEntries(ws.widgets.map((w) => [w.id, w.type]));
const b = await chromium.launch({ executablePath: process.env.CHROME_BIN });
const c = await b.newContext({ viewport: { width: 1366, height: 768 } });
await c.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, body: '' }));
await c.addInitScript(([k, v]) => {
  if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); }
  localStorage.setItem('classroom-widgets:seen-landing', '1');
  window.__inv = [];
  window.classroomNativeBridge = { postMessage: (m) => { if (m.type === 'widget-panels-changed') window.__inv.push(m.widgets.map((w) => w.widgetId)); } };
}, [fx.STORAGE_KEY, JSON.stringify(seed)]);
const p = await c.newPage();
await p.goto(`http://127.0.0.1:${port}/?dashboard=1&mode=canvas`);
await p.waitForFunction((n) => document.querySelectorAll('.widget-wrapper').length === n && !document.body.textContent.includes('Loading widget...'), ids.length);
// widget id of each wrapper, from the React key WidgetList gives each renderer
const wrapperIds = (sel) => p.evaluate(([sel, ids]) => {
  const known = new Set(ids);
  return [...document.querySelectorAll(sel)].map((el) => {
    let f = el[Object.keys(el).find((k) => k.startsWith('__reactFiber$'))];
    while (f && !known.has(f.key)) f = f.return;
    return f?.key ?? null;
  });
}, [sel, ids]);
const grab = (id) => p.evaluate(([id, ids]) => {
  const known = new Set(ids);
  const el = [...document.querySelectorAll('.widget-wrapper')].find((el) => { let f = el[Object.keys(el).find((k) => k.startsWith('__reactFiber$'))]; while (f && !known.has(f.key)) f = f.return; return f?.key === id; });
  const r = el.getBoundingClientRect();
  for (let y = r.top + 6; y < r.bottom - 6; y += 6) for (let x = r.left + 6; x < r.right - 6; x += 8) { const h = document.elementFromPoint(x, y); if (h && el.contains(h) && !h.closest('.no-drag, button, input, textarea, select, a')) return { x, y }; }
  return null;
}, [id, ids]);
const snapshot = async () => {
  await p.waitForTimeout(450); // persistence flushes after 300 ms
  const domIds = await wrapperIds('.widget-wrapper');
  const z = await p.evaluate(() => [...document.querySelectorAll('.widget-wrapper')].map((el) => Number(getComputedStyle(el).zIndex)));
  const stack = domIds.map((id, i) => ({ id, z: z[i], i })).sort((a, b2) => a.z - b2.z || a.i - b2.i).map((x) => x.id);
  const saved = await p.evaluate((k) => { const s = JSON.parse(localStorage.getItem(k)); return s.workspaces[s.currentWorkspaceId].widgets.map((w) => w.id); }, fx.STORAGE_KEY);
  const inv = await p.evaluate(() => window.__inv.at(-1) ?? null);
  return { inv, saved, stack, voice: saved.find((id) => typeOf[id] === W.TIMER), maxZ: Math.max(...z) };
};
const short = (id) => id?.split('-')[1];
const steps = [{ step: 'load', ...(await snapshot()) }];
// 30 clicks (crosses the 2n = 14 renumbering twice), repeats and two drags
const seq = [2, 0, 5, 5, 3, 1, 6, 0, 4, 2, 2, 3, 6, 1, 0, 5, 4, 3, 2, 1, 0, 6, 5, 4, 'drag3', 2, 0, 1, 'drag0', 6, 3, 3];
for (const s of seq) {
  if (typeof s === 'string') {
    const id = ids[Number(s.slice(4))]; const g = await grab(id);
    await p.mouse.move(g.x, g.y); await p.mouse.down(); for (let k = 1; k <= 8; k++) await p.mouse.move(g.x + k * 3, g.y + k * 2); await p.mouse.up();
  } else { const g = await grab(ids[s]); await p.mouse.click(g.x, g.y); }
  steps.push({ step: String(s), ...(await snapshot()) });
}
// column layout (canvas DOM order is not observable; stacking is): narrow the window, read the column order
await p.setViewportSize({ width: 500, height: 900 }); // NARROW_SCREEN_WIDTH is 540
await p.waitForFunction(() => document.querySelectorAll('.widget-wrapper').length > 0 && !document.querySelector('.board'), null, { timeout: 10000 });
await p.waitForTimeout(500);
const column = await wrapperIds('.widget-wrapper');
const result = { seed: seedKind, steps: steps.map((s) => ({ ...s, inv: s.inv?.map(short), saved: s.saved.map(short), stack: s.stack.map(short), voice: short(s.voice) })), column: column.map(short) };
writeFileSync(out, JSON.stringify(result, null, 1));
const last = result.steps.at(-1);
console.log(`${seedKind}: steps=${steps.length} maxZ(css) over run=${Math.max(...steps.map((s) => s.maxZ))} final saved=${last.saved.join(',')} stack=${last.stack.join(',')} inv=${last.inv?.join(',')} voice=${last.voice} column=${result.column.join(',')}`);
console.log(`stack==saved at every step: ${result.steps.every((s) => s.stack.join() === s.saved.join())}`);
await b.close(); srv.close();
