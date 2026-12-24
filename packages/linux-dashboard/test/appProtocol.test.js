const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

// Loads the compiled app:// handler against a temporary web root and returns
// a function that fetches a path through it.
function appProtocol(t) {
  const root = mkdtempSync(join(tmpdir(), 'app-protocol-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, 'index.html'), 'index page');
  mkdirSync(join(root, 'assets'));
  writeFileSync(join(root, 'assets', 'app 1.js'), 'script');
  let handler;
  const exports = {};
  runInNewContext(readFileSync(join(__dirname, '../out/main/appProtocol.js'), 'utf8'), {
    exports,
    Response,
    URL,
    require(name) {
      if (name === 'electron') return { protocol: { handle: (_scheme, handle) => { handler = handle; } } };
      if (name === './log') return { log: { error() {} } };
      if (name === './webRoot') return { resolveWebRoot: () => root };
      return require(name);
    },
  });
  exports.installProtocolHandler();
  return async (path) => {
    const response = await handler({ url: `app://classroomwidgets${path}` });
    return { status: response.status, body: await response.text() };
  };
}

test('app:// serves files by their percent-decoded path', async (t) => {
  const get = appProtocol(t);
  assert.deepEqual(await get('/assets/app%201.js'), { status: 200, body: 'script' });
  assert.deepEqual(await get('/widgets/timer'), { status: 200, body: 'index page' });
});

test('app:// answers a malformed percent escape with the app instead of failing the request', async (t) => {
  const get = appProtocol(t);
  assert.deepEqual(await get('/assets/%E0%A4%A.js'), { status: 200, body: 'index page' });
  assert.deepEqual(await get('/100%'), { status: 200, body: 'index page' });
});
