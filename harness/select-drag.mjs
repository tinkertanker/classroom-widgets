// Does a widget drag that starts on selectable text leave/show a text selection?
// A Randomiser sits pinned at the board's top-left; the drag starts on its placeholder text
// and sweeps left, so the widget can't follow (bounds=".board") and the pointer crosses text.
// Reports computed user-select of the grabbed text during the drag, the selection during the
// drag, and the selection after mouseup (+2 frames, when react-draggable clears its own).
// node select-drag.mjs <build> <port> [neg]   neg: force user-select:text inside widgets (control)
import { createRequire } from 'node:module';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
const wt = '/home/user/workspace/wt-click-cascade';
const require = createRequire(`${wt}/packages/teacher/package.json`);
const { chromium } = require('playwright-core');
const fx = await import(`${wt}/packages/teacher/e2e/perf/fixtures.mjs`);
const [root, port, neg] = [process.argv[2], Number(process.argv[3]), process.argv[4] === 'neg'];
const srv = createServer((q, r) => { let f = root + new URL(q.url, 'http://x').pathname; if (!existsSync(f) || statSync(f).isDirectory()) f = root + '/index.html'; r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'text/html' }); r.end(readFileSync(f)); });
await new Promise((ok) => srv.listen(port, '127.0.0.1', ok));
const seed = fx.workspaceStorage([{ type: fx.WidgetType.RANDOMISER, size: { width: 350, height: 250 }, position: { x: 0, y: 0 } }]);
const b = await chromium.launch({ executablePath: process.env.CHROME_BIN });
const c = await b.newContext({ viewport: { width: 1366, height: 768 } });
await c.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, body: '' }));
await c.addInitScript(([k, v]) => { localStorage.setItem(k, v); localStorage.setItem('classroom-widgets:seen-landing', '1'); }, [fx.STORAGE_KEY, JSON.stringify(seed)]);
const p = await c.newPage();
await p.goto(`http://127.0.0.1:${port}/`);
await p.waitForFunction(() => document.querySelectorAll('.widget-wrapper').length === 1 && !document.body.textContent.includes('Loading widget...'));
await p.waitForTimeout(300);
if (neg) await p.addStyleTag({ content: '.widget-wrapper, .widget-wrapper * { user-select: text !important; -webkit-user-select: text !important; }' });
// the placeholder text node and a point near its right end
const t = await p.evaluate(() => {
  const el = document.querySelector('.widget-wrapper');
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (!n.textContent.includes('Enter a list')) continue;
    const r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect();
    n.parentElement.setAttribute('data-grab', '1');
    return { x: b.right - 4, y: b.top + b.height / 2, left: b.left, text: n.textContent.trim() };
  }
});
if (!t) throw new Error('no placeholder text');
const userSelect = () => p.evaluate(() => getComputedStyle(document.querySelector('[data-grab]')).userSelect);
const before = await userSelect();
await p.mouse.move(t.x, t.y); await p.mouse.down();
await p.mouse.move(t.left + 2, t.y, { steps: 15 });
const during = { userSelect: await userSelect(), selected: await p.evaluate(() => window.getSelection().toString()), wrapperLeft: await p.evaluate(() => Math.round(document.querySelector('.widget-wrapper').getBoundingClientRect().left)) };
await p.mouse.up();
await p.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
const after = await p.evaluate(() => window.getSelection().toString());
console.log(JSON.stringify({ build: root.split('/').pop(), neg, text: t.text, userSelectBefore: before, userSelectDuring: during.userSelect, selectedDuring: during.selected.length, selectedAfter: after.length, selectedAfterText: after.slice(0, 30), wrapperLeftDuring: during.wrapperLeft }));
await b.close(); srv.close();
