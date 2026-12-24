const test = require('node:test');
const assert = require('node:assert/strict');

// The static routes only exist in production, and they read NODE_ENV when the
// module loads. node --test runs each file in its own process.
process.env.NODE_ENV = 'production';
const express = require('express');
const staticRoutes = require('./static');

async function withServer(run) {
  const app = express();
  app.use(staticRoutes);
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, () => resolve(listening));
  });
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('the root and unknown paths redirect to the current student app', async () => {
  await withServer(async (url) => {
    for (const [path, location] of [
      ['/', '/student/'],
      ['/index.html', '/student/'],
      ['/join/1234?code=1234', '/student/?code=1234'],
    ]) {
      const response = await fetch(`${url}${path}`, { redirect: 'manual' });
      assert.equal(response.status, 302, path);
      assert.equal(response.headers.get('location'), location, path);
    }

    const student = await fetch(`${url}/student/`);
    assert.equal(student.status, 200);
    assert.match(await student.text(), /src="\/student\/assets\//);
  });
});

test('API, admin and health paths are left to their own routes', async () => {
  await withServer(async (url) => {
    for (const path of ['/api/nope', '/admin', '/health']) {
      const response = await fetch(`${url}${path}`, { redirect: 'manual' });
      assert.equal(response.status, 404, path);
    }
  });
});
