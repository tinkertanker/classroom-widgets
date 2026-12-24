const test = require('node:test');
const assert = require('node:assert/strict');
const BAMLVoiceCommandService = require('./BAMLVoiceCommandService');
const sourceDefinitions = require('../../../shared/voiceCommandDefinitions.json');

const EXPECTED_TARGETS = Object.values(sourceDefinitions.widgets).map((widget) => widget.targetName);
const EXPECTED_ACTIONS = [
  ...Object.values(sourceDefinitions.widgets).flatMap((widget) => (
    widget.actions.map((action) => action.name)
  )),
  ...sourceDefinitions.genericActions.map((action) => action.name)
].sort();

/**
 * Build a service with a fake BAML client, so no tsx transpile or running Ollama
 * is needed. Returns the service plus the recorded calls.
 */
function makeService(handler) {
  const calls = [];
  const client = {
    async ParseVoiceCommand(transcript, widgetTargets, actionNames) {
      calls.push({ transcript, widgetTargets, actionNames });
      return handler(transcript);
    }
  };
  return { service: new BAMLVoiceCommandService({ client }), calls };
}

const OK_RESULT = {
  action: 'CREATE_SNAKE',
  target: 'snake',
  confidence: 0.9,
  parameters: {},
  feedback: { message: 'Starting Snake', type: 'success', shouldSpeak: true }
};

// Failure mode: transcript CR/LF and terminal escapes become physical log
// records/control sequences even though the parser still needs the original text.
test('transcript logging escapes record delimiters without changing the parsed input', async (t) => {
  const transcript = 'start\r\nFORGED_TRANSCRIPT_RECORD\u001b[2J';
  const logs = [];
  t.mock.method(console, 'log', (...args) => logs.push(require('node:util').format(...args)));
  let parsed;
  const { service } = makeService((input) => { parsed = input; return OK_RESULT; });
  await service.processVoiceCommand(transcript);
  assert.equal(parsed, transcript);
  const processing = logs.find(line => line.includes('BAML processing:'));
  assert.ok(processing);
  assert.ok(!/[\r\n\u001b]/.test(processing));
  assert.ok(processing.includes('FORGED_TRANSCRIPT_RECORD'));
});

test('passes the shared widget/action catalog into ParseVoiceCommand', async () => {
  const { service, calls } = makeService(() => OK_RESULT);

  await service.processVoiceCommand('start a snake game');

  assert.equal(calls.length, 1);
  assert.equal(calls[0].transcript, 'start a snake game');
  assert.deepEqual(calls[0].widgetTargets, EXPECTED_TARGETS);
  assert.deepEqual(calls[0].actionNames, EXPECTED_ACTIONS);
});

test('an UNKNOWN action is not a success and gets a not_understood default feedback', async () => {
  const { service } = makeService(() => ({
    action: 'UNKNOWN',
    target: 'unknown',
    confidence: 0.9,
    parameters: {}
  }));

  const result = await service.processVoiceCommand('banana hammock');

  assert.equal(result.success, false);
  assert.equal(result.command.action, 'UNKNOWN');
  assert.equal(result.command.target, 'unknown');
  assert.equal(result.feedback.type, 'not_understood');
  assert.match(result.feedback.message, /banana hammock/);
});

test('a low-confidence parse is normalized to UNKNOWN so the teacher cannot execute it', async () => {
  const { service } = makeService(() => ({
    action: 'CREATE_TIMER',
    target: 'timer',
    confidence: 0.3,
    parameters: { duration: 300 },
    feedback: { message: 'Creating a timer', type: 'success', shouldSpeak: true }
  }));

  const result = await service.processVoiceCommand('maybe a timer');

  assert.equal(result.success, false);
  assert.equal(result.command.action, 'UNKNOWN');
  assert.equal(result.command.target, 'unknown');
  assert.deepEqual(result.command.parameters, {});
  assert.equal(result.feedback.type, 'not_understood');
  assert.doesNotMatch(result.feedback.message, /Creating a timer/);
  assert.equal(result.command.confidence, 0.3);
});

test('an action/target mismatch is normalized to UNKNOWN', async () => {
  const { service } = makeService(() => ({
    action: 'STOP_TIMER',
    target: 'poll',
    confidence: 0.95,
    parameters: {},
    feedback: { message: 'Stopping the poll', type: 'success', shouldSpeak: true }
  }));

  const result = await service.processVoiceCommand('stop the poll');

  assert.equal(result.success, false);
  assert.equal(result.command.action, 'UNKNOWN');
  assert.equal(result.command.target, 'unknown');
  assert.equal(result.feedback.type, 'not_understood');
});

test('LAUNCH_WIDGET accepts any canonical widget target from the shared catalog', async () => {
  const { service } = makeService(() => ({
    action: 'LAUNCH_WIDGET',
    target: 'visualiser',
    confidence: 0.9,
    parameters: {}
  }));

  const result = await service.processVoiceCommand('launch the visualiser');

  assert.equal(result.success, true);
  assert.equal(result.command.action, 'LAUNCH_WIDGET');
  assert.equal(result.command.target, 'visualiser');
});

test('a client failure falls back to an UNKNOWN command with alternatives', async () => {
  const { service } = makeService(() => {
    throw new Error('ollama is not running');
  });

  const result = await service.processVoiceCommand('create a timer');

  assert.equal(result.success, false);
  assert.equal(result.command.action, 'UNKNOWN');
  assert.equal(result.command.target, 'unknown');
  assert.equal(result.feedback.type, 'error');
  assert.match(result.feedback.message, /ollama is not running/);
  assert.deepEqual(
    result.alternatives.map((alternative) => alternative.action),
    ['CREATE_TIMER', 'CREATE_LIST', 'RANDOMISE']
  );
});

// Failure mode: a broken generated client or native module is reported as a
// missing tsx install, so the operator chases the wrong fix.
test('reports the real reason the BAML client failed to load', async (t) => {
  require('tsx/cjs');
  const clientPath = require.resolve('../../baml_client');
  const saved = require.cache[clientPath];
  require.cache[clientPath] = {
    id: clientPath, filename: clientPath, loaded: true,
    get exports() { throw new Error('generated client is out of date: regenerate it'); }
  };
  t.after(() => {
    if (saved) require.cache[clientPath] = saved;
    else delete require.cache[clientPath];
  });
  const errors = [];
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'error', (...args) => errors.push(require('node:util').format(...args)));

  await new BAMLVoiceCommandService().processVoiceCommand('start a snake game');

  const logged = errors.join('\n');
  assert.match(logged, /generated client is out of date/);
  assert.doesNotMatch(logged, /requires tsx/);
});
