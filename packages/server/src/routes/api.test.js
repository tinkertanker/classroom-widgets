const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const apiRoutes = require('./api');
const SessionManager = require('../services/SessionManager');
const { stopRateLimiterCleanup } = require('../middleware/rateLimit');

async function withApiServer(t, sessionManager, callback) {
  const app = express();
  app.use(express.json());
  app.use('/api', apiRoutes(sessionManager));
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  t.after(() => stopRateLimiterCleanup());

  try {
    const { port } = server.address();
    return await callback(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
}

function createSessionManager() {
  return {
    cleanupCalls: 0,
    cleanupInactiveSessions() {
      this.cleanupCalls += 1;
    },
    getStats() {
      return { activeSessions: 0 };
    }
  };
}

test('POST /api/admin/cleanup rejects forged Bearer undefined when ADMIN_TOKEN is unset', async (t) => {
  const previousAdminToken = process.env.ADMIN_TOKEN;
  t.after(() => {
    if (previousAdminToken === undefined) {
      delete process.env.ADMIN_TOKEN;
    } else {
      process.env.ADMIN_TOKEN = previousAdminToken;
    }
  });

  delete process.env.ADMIN_TOKEN;
  const sessionManager = createSessionManager();

  await withApiServer(t, sessionManager, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/admin/cleanup`, {
      method: 'POST',
      headers: { authorization: 'Bearer undefined' }
    });
    const body = await response.json();

    assert.equal(response.status, 401);
    assert.equal(body.success, false);
    assert.equal(sessionManager.cleanupCalls, 0);
  });
});

test('POST /api/admin/cleanup accepts a configured ADMIN_TOKEN', async (t) => {
  const previousAdminToken = process.env.ADMIN_TOKEN;
  t.after(() => {
    if (previousAdminToken === undefined) {
      delete process.env.ADMIN_TOKEN;
    } else {
      process.env.ADMIN_TOKEN = previousAdminToken;
    }
  });

  process.env.ADMIN_TOKEN = 'test-admin-token';
  const sessionManager = createSessionManager();

  await withApiServer(t, sessionManager, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/admin/cleanup`, {
      method: 'POST',
      headers: { authorization: 'Bearer test-admin-token' }
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.success, true);
    assert.equal(sessionManager.cleanupCalls, 1);
  });
});

test('GET /api/sessions/:code/exists reports live sessions only', async (t) => {
  const sessionManager = new SessionManager();
  t.after(() => {
    sessionManager.stopCleanupInterval();
  });

  await withApiServer(t, sessionManager, async (baseUrl) => {
    const session = sessionManager.createSession();
    const live = await fetch(`${baseUrl}/api/sessions/${session.code}/exists`);
    assert.equal(live.status, 200);
    assert.equal((await live.json()).exists, true);

    sessionManager.deleteSession(session.code);
    const gone = await fetch(`${baseUrl}/api/sessions/${session.code}/exists`);
    assert.equal(gone.status, 200);
    assert.equal((await gone.json()).exists, false);
  });
});
