// Checks that widgets added after load (lazy module fetch) leave "Loading widget..." on their own:
// guards the memo()+Suspense regression e2197833 described. node suspense-check.mjs <buildDir> <port>
import { createRequire } from 'node:module';
const require = createRequire('/home/user/workspace/wt-click-cascade/packages/teacher/package.json');
const { chromium } = require('playwright-core');
const fx = await import('/home/user/workspace/wt-click-cascade/packages/teacher/e2e/perf/fixtures.mjs');
const { createServer } = await import('node:http');
const { readFileSync, existsSync, statSync } = await import('node:fs');
const [root, port] = [process.argv[2], Number(process.argv[3])];
const srv = createServer((q, r) => { let f = root + new URL(q.url, 'http://x').pathname; if (!existsSync(f) || statSync(f).isDirectory()) f = root + '/index.html'; r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'text/html' }); r.end(readFileSync(f)); });
await new Promise((ok) => srv.listen(port, '127.0.0.1', ok));
const s = fx.workspaceStorage([{ type: 3, size: { width: 350, height: 240 }, position: { x: 40, y: 40 } }]);
const b = await chromium.launch({ executablePath: process.env.CHROME_BIN });
const c = await b.newContext({ viewport: { width: 1366, height: 768 } });
await c.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, body: '' }));
await c.addInitScript(([k, v]) => { localStorage.setItem(k, v); localStorage.setItem('classroom-widgets:seen-landing', '1'); }, [fx.STORAGE_KEY, JSON.stringify(s)]);
if (process.env.SLOW) await c.route(/\/assets\/.*\.js$/, async (r) => { await new Promise((ok) => setTimeout(ok, Number(process.env.SLOW))); await r.continue(); });
const p = await c.newPage();
await p.goto(`http://127.0.0.1:${port}/`);
await p.waitForFunction(() => document.querySelectorAll('.widget-wrapper').length === 1 && !document.body.textContent.includes('Loading widget...'));
const results = [];
for (const name of ['Randomiser', 'Timer', 'List', 'Traffic Light']) {
  await p.locator('button', { hasText: new RegExp(`^${name}$`) }).first().click();
  const t0 = Date.now();
  let ok = true;
  try { await p.waitForFunction(() => !document.body.textContent.includes('Loading widget...'), null, { timeout: 20000 }); } catch { ok = false; }
  results.push(`${name}: ${ok ? 'loaded' : 'STUCK'} in ${Date.now() - t0} ms`);
}
results.push(`wrappers=${await p.evaluate(() => document.querySelectorAll('.widget-wrapper').length)}`);
await p.screenshot({ path: `/tmp/hr-suspense-${port}.png` });
console.log(results.join('; '));
await b.close(); srv.close();
