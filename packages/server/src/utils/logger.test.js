process.env.LOG_LEVEL = 'info';

const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { logger } = require('./logger');

describe('logger', () => {
  let lines;
  let originalLog;

  beforeEach(() => {
    lines = [];
    originalLog = console.log;
    console.log = (line) => lines.push(line.replace(/\x1b\[\d+m/g, ''));
  });

  afterEach(() => {
    console.log = originalLog;
  });

  it('prints the message and stack of an Error argument', () => {
    const error = new Error('room map corrupted');
    logger.error('session:cleanupRooms', error);

    assert.equal(lines.length, 1);
    assert.match(lines[0], /session:cleanupRooms/);
    assert.match(lines[0], /room map corrupted/);
    assert.ok(lines[0].includes(error.stack.split('\n')[1].trim()), 'stack frame missing');
  });

  it('prints every argument after the message', () => {
    logger.warn('activity:update', 'Activity room not found', { widgetId: 'widget-42' });
    logger.info('Updating room isActive from', false, 'to', true);

    assert.match(lines[0], /activity:update Activity room not found \{ widgetId: 'widget-42' \}/);
    assert.match(lines[1], /Updating room isActive from false to true$/);
  });

  it('prints null and undefined arguments instead of throwing', () => {
    logger.warn('context', null, undefined);

    assert.match(lines[0], /context null undefined$/);
  });

  it('keeps a client-supplied string with a line break on one log line', () => {
    logger.info('Session not found:', 'AB\r\n[2026-01-01T00:00:00.000Z] [ERROR] forged');

    assert.equal(lines.length, 1);
    assert.doesNotMatch(lines[0], /[\r\n]/);
    assert.match(lines[0], /Session not found: 'AB\\r\\n/);
  });

  it('keeps a long string with a line break, or a C1 control character, on one escaped line', () => {
    logger.info('Session not found:', `${'A'.repeat(120)}\n[ERROR] forged`);
    logger.info('Session not found:', 'AB\x9b31m');

    assert.equal(lines.length, 2);
    assert.doesNotMatch(lines[0], /[\r\n]/);
    assert.doesNotMatch(lines[1], /\x9b/);
  });

  it('keeps a long multi-line string inside a logged object on one line', () => {
    logger.info('session:cleanupRooms', 'Received cleanup request', { sessionCode: `${'A'.repeat(100)}\n[ERROR] forged` });
    logger.info('session:cleanupRooms', 'Received cleanup request', { sessionCode: { a: { b: { c: 1 } } }, activeWidgetIds: [] });

    assert.equal(lines.length, 2);
    assert.doesNotMatch(lines[0], /[\r\n]/);
    assert.doesNotMatch(lines[1], /[\r\n]/);
  });

  it('does not treat % in the message as a format placeholder', () => {
    logger.info('GET /%s/%d', 'extra');

    assert.match(lines[0], /GET \/%s\/%d extra$/);
  });
});
