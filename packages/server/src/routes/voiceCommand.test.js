const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const voiceCommandRouter = require('./voiceCommand');
const { stopRateLimiterCleanup } = require('../middleware/socketAuth');

const startServer = (app) => new Promise((resolve) => {
  const server = app.listen(0, () => resolve(server));
});

const buildVoiceApp = () => {
  const app = express();
  app.use(express.json({ limit: '64kb' }));
  app.use('/api/voice-command', voiceCommandRouter);
  return app;
};

describe('POST /api/voice-command hardening', () => {
  let server;
  let baseUrl;

  before(async () => {
    server = await startServer(buildVoiceApp());
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    stopRateLimiterCleanup();
  });

  const postTranscript = (body) => fetch(`${baseUrl}/api/voice-command`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  it('rejects transcripts over MAX_TRANSCRIPT_LENGTH quickly', async () => {
    const transcript = 'create banner ' + 'a'.repeat(5000);
    const start = Date.now();
    const res = await postTranscript({ transcript });
    const elapsed = Date.now() - start;
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.error, /too long/i);
    assert.ok(elapsed < 500, `took ${elapsed}ms`);
  });

  it('handles a transcript exactly at the cap without blowup', async () => {
    const transcript = ('create banner ' + 'a'.repeat(1000)).slice(0, 1000);
    assert.equal(transcript.length, 1000);
    const start = Date.now();
    const res = await postTranscript({ transcript });
    const elapsed = Date.now() - start;
    assert.equal(res.status, 200);
    assert.ok(elapsed < 500, `took ${elapsed}ms`);
  });

  it('matches a known transcript to its command', async () => {
    const res = await postTranscript({ transcript: 'create a timer', context: {}, userPreferences: {} });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.command.action, 'CREATE_TIMER');
    assert.equal(body.command.target, 'timer');
  });

  it('rejects gibberish via the intent prefilter without leaking internal markers', async () => {
    const res = await postTranscript({
      transcript: 'blargle wibble frobnicate quantum zebra',
      context: {},
      userPreferences: {}
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, false);
    assert.equal(body.command.action, 'UNKNOWN');
    assert.ok(!('viaIntentPrefilter' in body), 'viaIntentPrefilter must not leak');
    assert.ok(!('skipAIFallback' in body), 'skipAIFallback must not leak');
  });

  it('starts an existing poll for "start the poll" but creates one for "start a poll"', async () => {
    const expected = {
      'start the poll': 'START_POLL',
      'start poll': 'START_POLL',
      'start my poll': 'START_POLL',
      'start a poll': 'CREATE_POLL',
      'start a new poll': 'CREATE_POLL',
      'start another poll': 'CREATE_POLL',
      'start up a poll': 'CREATE_POLL',
      'create a poll': 'CREATE_POLL',
      'make a poll': 'CREATE_POLL'
    };
    for (const [transcript, action] of Object.entries(expected)) {
      const res = await postTranscript({ transcript, context: {}, userPreferences: {} });
      const body = await res.json();
      assert.equal(body.command.action, action, `"${transcript}"`);
    }
  });

  it('does not send internal error text to the client on a 500', async (t) => {
    const PatternMatchingService = require('../services/PatternMatchingService');
    t.mock.method(console, 'error', () => {});
    t.mock.method(PatternMatchingService.prototype, 'processVoiceCommand', async () => {
      throw new Error('ENOENT /srv/app/secret/path');
    });
    const res = await postTranscript({ transcript: 'create a timer' });
    assert.equal(res.status, 500);
    const text = await res.text();
    assert.ok(!text.includes('/srv/app/secret/path'), text);
  });

  it('resolves both randomise and randomize spellings', async () => {
    for (const transcript of ['randomise', 'randomize']) {
      const res = await postTranscript({ transcript, context: {}, userPreferences: {} });
      const body = await res.json();
      assert.equal(body.success, true, `"${transcript}" should match`);
      assert.equal(body.command.action, 'RANDOMISE', `"${transcript}" should resolve to RANDOMISE`);
    }
  });
});

describe('GET /api/voice-command/health with USE_BAML=true', () => {
  const servicePath = require.resolve('../services/BAMLVoiceCommandService');
  const routePath = require.resolve('./voiceCommand');
  const saved = { service: require.cache[servicePath], route: require.cache[routePath], useBaml: process.env.USE_BAML };
  let modelCalls = 0;
  let server;
  let baseUrl;

  before(async () => {
    // Anyone on the internet can call /health, so every model call it makes is
    // one an attacker can trigger for free.
    class FakeBamlService {
      async processVoiceCommand() { modelCalls++; throw new Error('model down'); }
      async healthCheck() { modelCalls++; return { status: 'healthy' }; }
    }
    require.cache[servicePath] = { id: servicePath, filename: servicePath, loaded: true, exports: FakeBamlService };
    delete require.cache[routePath];
    process.env.USE_BAML = 'true';
    const app = express();
    app.use('/api/voice-command', require('./voiceCommand'));
    server = await startServer(app);
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    for (const [path, entry] of [[servicePath, saved.service], [routePath, saved.route]]) {
      if (entry) require.cache[path] = entry;
      else delete require.cache[path];
    }
    if (saved.useBaml === undefined) delete process.env.USE_BAML;
    else process.env.USE_BAML = saved.useBaml;
  });

  it('reports BAML as configured without calling the model', async () => {
    for (let i = 0; i < 3; i++) {
      const res = await fetch(`${baseUrl}/api/voice-command/health`);
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.llmService.bamlAvailable, true);
    }
    assert.equal(modelCalls, 0);
  });
});
