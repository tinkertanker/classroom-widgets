const { describe, it, before, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { setupGlobalErrorHandlers } = require('./errorHandler');

describe('global unhandledRejection handler', () => {
  let logged;
  let originalError;
  let onUnhandledRejection;

  // node:test listens for unhandledRejection itself, so call the handler
  // directly instead of emitting the event.
  before(() => {
    const existing = [...process.listeners('unhandledRejection'), ...process.listeners('uncaughtException')];
    setupGlobalErrorHandlers();
    const added = (event) => process.listeners(event).find((l) => !existing.includes(l));
    onUnhandledRejection = added('unhandledRejection');
    process.off('unhandledRejection', onUnhandledRejection);
    process.off('uncaughtException', added('uncaughtException'));
  });

  beforeEach(() => {
    logged = [];
    originalError = console.error;
    console.error = (...args) => logged.push(args);
  });

  afterEach(() => {
    console.error = originalError;
  });

  // Production logs the entry as a JSON string, development as an object.
  const errorLog = () => {
    const entry = logged.find(([label]) => label === 'Error Log:')[1];
    return typeof entry === 'string' ? JSON.parse(entry) : entry;
  };

  it('keeps the stack of the rejected Error', () => {
    const reason = new Error('database went away');
    onUnhandledRejection(reason, Promise.resolve());

    assert.equal(errorLog().message, 'database went away');
    assert.equal(errorLog().stack, reason.stack);
  });

  it('logs a non-Error rejection reason as the message', () => {
    onUnhandledRejection('timeout', Promise.resolve());

    assert.equal(errorLog().message, 'timeout');
  });
});
