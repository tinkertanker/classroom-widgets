const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { UsageLog, normaliseClientEvent } = require('./usageLog');

// Ways the usage log can fail, written before the implementation:
// - a client payload smuggles extra fields (names, free text) into the log
// - a client string breaks out of its JSON line or bloats the file
// - unknown events or widget names pollute the counts
// - with no directory configured it still writes files somewhere
// - events either side of local midnight land in the wrong day's file
// - a line truncated by a crash makes the whole day unreadable
// - a device seen on several days counts as several unique devices
// - a cached past day hides events, or today's numbers go stale
// - retention deletes unrelated files, or keeps expired days forever
// - a write failure throws into the socket handler

const CLIENT = '0f8c2a52-2f38-4f6b-9d1e-3b7f2b9d6a10';
const VISIT = 'b1f1c6f4-7f39-4a1e-8d0c-2a1b3c4d5e6f';

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-log-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function createLog(dir, clock, options = {}) {
  return new UsageLog({
    dir: path.join(dir, 'usage'),
    timeZone: 'Asia/Singapore',
    retentionDays: 30,
    now: () => clock.now,
    ...options
  });
}

test('client payloads keep only known fields with safe values', () => {
  assert.deepEqual(
    normaliseClientEvent({ event: 'widget_add', clientId: CLIENT, visitId: VISIT, widget: 'POLL', surface: 'desktop', name: 'Alice' }),
    { e: 'widget_add', c: CLIENT, v: VISIT, w: 'POLL', s: 'desktop' }
  );
  assert.deepEqual(
    normaliseClientEvent({ event: 'app_open', clientId: CLIENT, visitId: VISIT, surface: 'smart-fridge' }),
    { e: 'app_open', c: CLIENT, v: VISIT }
  );
});

test('malformed client payloads are dropped', () => {
  const base = { event: 'app_open', clientId: CLIENT, visitId: VISIT };
  const rejected = [
    null,
    undefined,
    'app_open',
    [base],
    { ...base, event: 'delete_everything' },
    { ...base, event: '__proto__' },
    { ...base, clientId: undefined },
    { ...base, clientId: 'short' },
    { ...base, clientId: 'x'.repeat(65) },
    { ...base, clientId: `${CLIENT}"}\n{"e":"app_open` },
    { ...base, visitId: 42 },
    { ...base, event: 'widget_add' },
    { ...base, event: 'widget_add', widget: 'poll; drop' },
    { ...base, event: 'widget_add', widget: 'A'.repeat(41) },
    { ...base, event: 'widget_add', widget: 11 },
    // Empty segments would break the dashboard's name formatter
    { ...base, event: 'widget_add', widget: 'POLL__X' },
    { ...base, event: 'widget_add', widget: 'POLL_' }
  ];
  for (const payload of rejected) {
    assert.equal(normaliseClientEvent(payload), null, JSON.stringify(payload));
  }
});

test('with no directory configured nothing is written and the summary says so', async (t) => {
  const dir = tempDir(t);
  const log = new UsageLog({ dir: '', now: () => Date.now() });
  log.record({ e: 'app_open', c: CLIENT, v: VISIT });
  const summary = await log.summarise({ days: 7 });
  assert.equal(log.enabled, false);
  assert.equal(summary.enabled, false);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('events are filed under the configured time zone day', async (t) => {
  const dir = tempDir(t);
  const clock = { now: Date.parse('2026-10-05T15:59:59Z') }; // 23:59:59 in Singapore
  const log = createLog(dir, clock);

  log.record({ e: 'app_open', c: CLIENT, v: VISIT });
  clock.now = Date.parse('2026-10-05T16:00:01Z'); // 00:00:01 on the 6th
  log.record({ e: 'app_open', c: CLIENT, v: VISIT });
  await log.flush();

  assert.deepEqual(fs.readdirSync(path.join(dir, 'usage')).sort(), ['2026-10-05.jsonl', '2026-10-06.jsonl']);
  const summary = await log.summarise({ days: 2 });
  assert.deepEqual(summary.days.map(d => [d.date, d.appOpens]), [['2026-10-05', 1], ['2026-10-06', 1]]);
});

test('a truncated line is skipped and the rest of the day still counts', async (t) => {
  const dir = tempDir(t);
  const clock = { now: Date.parse('2026-10-06T04:00:00Z') };
  const log = createLog(dir, clock);
  log.record({ e: 'app_open', c: CLIENT, v: VISIT });
  await log.flush();
  fs.appendFileSync(path.join(dir, 'usage', '2026-10-06.jsonl'), '{"t":1,"e":"app_op');
  fs.appendFileSync(path.join(dir, 'usage', '2026-10-06.jsonl'), '\n["not","an","event"]\nnull\n');
  log.record({ e: 'widget_add', c: CLIENT, v: VISIT, w: 'TIMER' });

  const summary = await log.summarise({ days: 1 });
  assert.equal(summary.totals.appOpens, 1);
  assert.equal(summary.totals.widgetAdds, 1);
});

test('unique devices and visits are counted once across the whole range', async (t) => {
  const dir = tempDir(t);
  const clock = { now: Date.parse('2026-10-04T02:00:00Z') };
  const log = createLog(dir, clock);
  const other = '7d3a1c9e-0000-4000-8000-000000000001';

  log.record({ e: 'app_open', c: CLIENT, v: VISIT, s: 'web' });
  log.record({ e: 'widget_add', c: CLIENT, v: VISIT, w: 'POLL' });
  log.record({ e: 'session_start' });
  log.record({ e: 'student_join' });
  log.record({ e: 'student_join' });
  clock.now = Date.parse('2026-10-06T02:00:00Z');
  log.record({ e: 'app_open', c: CLIENT, v: 'visit-two-00000000', s: 'web' });
  log.record({ e: 'widget_add', c: CLIENT, v: 'visit-two-00000000', w: 'POLL' });
  log.record({ e: 'app_open', c: other, v: 'visit-three-000000', s: 'desktop' });
  log.record({ e: 'widget_add', c: other, v: 'visit-three-000000', w: 'TIMER' });

  const summary = await log.summarise({ days: 3 });
  assert.deepEqual(summary.days.map(d => d.date), ['2026-10-04', '2026-10-05', '2026-10-06']);
  assert.deepEqual(summary.days.map(d => d.uniqueClients), [1, 0, 2]);
  assert.deepEqual(summary.totals, {
    appOpens: 3,
    visits: 3,
    uniqueClients: 2,
    webClients: 1,
    desktopClients: 1,
    widgetAdds: 3,
    sessions: 1,
    studentJoins: 2
  });
  assert.deepEqual(summary.widgets, [
    { widget: 'POLL', adds: 2, uniqueClients: 1 },
    { widget: 'TIMER', adds: 1, uniqueClients: 1 }
  ]);

  const lastDayOnly = await log.summarise({ days: 1 });
  assert.equal(lastDayOnly.totals.uniqueClients, 2);
  assert.equal(lastDayOnly.totals.sessions, 0);
});

test('past days are read once while today keeps updating', async (t) => {
  const dir = tempDir(t);
  const clock = { now: Date.parse('2026-10-05T02:00:00Z') };
  const log = createLog(dir, clock);
  log.record({ e: 'app_open', c: CLIENT, v: VISIT });
  clock.now = Date.parse('2026-10-06T02:00:00Z');
  log.record({ e: 'app_open', c: CLIENT, v: VISIT });

  assert.equal((await log.summarise({ days: 2 })).totals.appOpens, 2);
  log.record({ e: 'app_open', c: CLIENT, v: VISIT });
  assert.equal((await log.summarise({ days: 2 })).totals.appOpens, 3);

  // A past day's file is not re-read once summarised.
  fs.writeFileSync(path.join(dir, 'usage', '2026-10-05.jsonl'), '');
  assert.equal((await log.summarise({ days: 2 })).totals.appOpens, 3);
});

// Today's file is read incrementally, so it can fail by:
// - counting the same bytes twice when summaries overlap
// - dropping or garbling a line whose write was split across reads,
//   including inside a multi-byte character
// - keeping old counts after today's file shrinks, is replaced or is deleted
// - carrying today's counts into tomorrow, or losing yesterday's last events
test('overlapping summaries count today once', async (t) => {
  const dir = tempDir(t);
  const clock = { now: Date.parse('2026-10-06T02:00:00Z') };
  const log = createLog(dir, clock);
  for (let i = 0; i < 50; i++) log.record({ e: 'student_join' });

  const summaries = await Promise.all([1, 2, 3].map(() => log.summarise({ days: 2 })));
  for (const summary of summaries) {
    assert.equal(summary.totals.studentJoins, 50);
    assert.equal(summary.days[1].studentJoins, 50);
  }
  log.record({ e: 'student_join' });
  assert.equal((await log.summarise({ days: 1 })).totals.studentJoins, 51);
});

test('a line written in pieces counts once it is complete, even split inside a character', async (t) => {
  const dir = tempDir(t);
  const clock = { now: Date.parse('2026-10-06T02:00:00Z') };
  const log = createLog(dir, clock);
  const file = path.join(dir, 'usage', '2026-10-06.jsonl');
  const line = Buffer.from('{"t":1,"e":"app_open","c":"appareil-é-0001","v":"visit-0000001"}\n');
  const cut = line.indexOf('é') + 1; // between the two bytes of é

  log.record({ e: 'student_join' });
  await log.flush();
  fs.appendFileSync(file, line.subarray(0, cut));
  assert.equal((await log.summarise({ days: 1 })).totals.appOpens, 0);
  fs.appendFileSync(file, line.subarray(cut));
  fs.appendFileSync(file, line);
  const summary = await log.summarise({ days: 1 });
  assert.equal(summary.totals.appOpens, 2);
  assert.equal(summary.totals.uniqueClients, 1);
  assert.equal(summary.totals.studentJoins, 1);
});

test('today is recounted when its file shrinks, is replaced or is deleted', async (t) => {
  const dir = tempDir(t);
  const clock = { now: Date.parse('2026-10-06T02:00:00Z') };
  const log = createLog(dir, clock);
  const file = path.join(dir, 'usage', '2026-10-06.jsonl');
  const join = `${JSON.stringify({ t: 1, e: 'student_join' })}\n`;
  const open = `${JSON.stringify({ t: 1, e: 'app_open', c: CLIENT, v: VISIT })}\n`;

  for (let i = 0; i < 3; i++) log.record({ e: 'student_join' });
  assert.equal((await log.summarise({ days: 1 })).totals.studentJoins, 3);

  fs.writeFileSync(file, join); // truncated
  assert.equal((await log.summarise({ days: 1 })).totals.studentJoins, 1);

  fs.writeFileSync(file, open + join + join); // rewritten in place, longer than before
  let summary = await log.summarise({ days: 1 });
  assert.deepEqual([summary.totals.appOpens, summary.totals.studentJoins], [1, 2]);

  fs.writeFileSync(`${file}.new`, join + join + join + join); // replaced by a new file
  fs.renameSync(`${file}.new`, file);
  summary = await log.summarise({ days: 1 });
  assert.deepEqual([summary.totals.appOpens, summary.totals.studentJoins], [0, 4]);

  fs.unlinkSync(file);
  assert.equal((await log.summarise({ days: 1 })).totals.studentJoins, 0);
  log.record({ e: 'student_join' });
  assert.equal((await log.summarise({ days: 1 })).totals.studentJoins, 1);
});

test('at midnight yesterday keeps all its events and today starts from zero', async (t) => {
  const dir = tempDir(t);
  const clock = { now: Date.parse('2026-10-05T15:00:00Z') }; // 23:00 in Singapore
  const log = createLog(dir, clock);
  log.record({ e: 'student_join' });
  assert.equal((await log.summarise({ days: 1 })).totals.studentJoins, 1);
  clock.now = Date.parse('2026-10-05T15:59:59Z');
  log.record({ e: 'student_join' });
  clock.now = Date.parse('2026-10-05T16:00:01Z');
  log.record({ e: 'session_start' });

  const summary = await log.summarise({ days: 2 });
  assert.deepEqual(summary.days.map(d => [d.date, d.studentJoins, d.sessions]), [
    ['2026-10-05', 2, 0],
    ['2026-10-06', 0, 1]
  ]);
});

test('the requested range is clamped to the retention window', async (t) => {
  const dir = tempDir(t);
  const clock = { now: Date.parse('2026-10-06T02:00:00Z') };
  const log = createLog(dir, clock);
  assert.equal((await log.summarise({ days: 10_000 })).days.length, 30);
  assert.equal((await log.summarise({ days: -5 })).days.length, 1);
  assert.equal((await log.summarise({ days: 'abc' })).days.length, 30);
});

test('pruning removes only expired day files', async (t) => {
  const dir = tempDir(t);
  const usageDir = path.join(dir, 'usage');
  fs.mkdirSync(usageDir);
  for (const name of ['2026-09-06.jsonl', '2026-09-07.jsonl', '2026-10-06.jsonl', 'notes.txt', '2020-01-01.backup']) {
    fs.writeFileSync(path.join(usageDir, name), '');
  }
  const clock = { now: Date.parse('2026-10-06T02:00:00Z') };
  await createLog(dir, clock).prune();
  assert.deepEqual(fs.readdirSync(usageDir).sort(), ['2020-01-01.backup', '2026-09-07.jsonl', '2026-10-06.jsonl', 'notes.txt']);
});

test('a write failure is logged, not thrown', async (t) => {
  const dir = tempDir(t);
  const blocker = path.join(dir, 'not-a-dir');
  fs.writeFileSync(blocker, '');
  const log = new UsageLog({ dir: path.join(blocker, 'usage'), now: () => Date.now() });
  assert.doesNotThrow(() => log.record({ e: 'app_open', c: CLIENT, v: VISIT }));
  await assert.doesNotReject(log.flush());
});

// Comparing with the previous period can fail by:
// - letting the previous window overlap the current one
// - reporting a previous window that runs past the retention limit as if complete
test('the previous period is the same length, just before the range, and only when retained', async (t) => {
  const dir = tempDir(t);
  const clock = { now: Date.parse('2026-10-01T02:00:00Z') };
  const log = createLog(dir, clock);
  const other = '7d3a1c9e-0000-4000-8000-000000000001';

  log.record({ e: 'app_open', c: CLIENT, v: VISIT });          // 1 Oct: previous window
  log.record({ e: 'session_start' });
  clock.now = Date.parse('2026-10-03T02:00:00Z');
  log.record({ e: 'app_open', c: CLIENT, v: 'visit-two-00000000' }); // 3 Oct: previous window
  clock.now = Date.parse('2026-10-04T02:00:00Z');
  log.record({ e: 'app_open', c: other, v: 'visit-three-000000' }); // 4 Oct: current window
  clock.now = Date.parse('2026-10-06T02:00:00Z');

  const summary = await log.summarise({ days: 3 });
  assert.equal(summary.from, '2026-10-04');
  assert.deepEqual(summary.previous.from, '2026-10-01');
  assert.deepEqual(summary.previous.to, '2026-10-03');
  assert.equal(summary.previous.totals.appOpens, 2);
  assert.equal(summary.previous.totals.uniqueClients, 1);
  assert.equal(summary.previous.totals.sessions, 1);
  assert.equal(summary.totals.appOpens, 1);

  // 30-day retention cannot cover two 20-day windows.
  assert.equal((await log.summarise({ days: 20 })).previous, null);
  assert.notEqual((await log.summarise({ days: 15 })).previous, null);
});

// The recent-events feed can fail by:
// - growing without bound
// - leaking device or visit IDs to the dashboard
// - disappearing when history logging is off (it is in memory only)
test('recent events are newest first, capped, and carry no IDs', () => {
  let now = Date.parse('2026-10-06T02:00:00Z');
  const log = new UsageLog({ dir: '', now: () => now, recentLimit: 3 });
  log.record({ e: 'app_open', c: CLIENT, v: VISIT, s: 'desktop' });
  now += 1000;
  log.record({ e: 'widget_add', c: CLIENT, v: VISIT, w: 'POLL', s: 'web' });
  now += 1000;
  log.record({ e: 'session_start' });
  now += 1000;
  log.record({ e: 'student_join' });

  assert.deepEqual(log.recent(), [
    { t: now, e: 'student_join' },
    { t: now - 1000, e: 'session_start' },
    { t: now - 2000, e: 'widget_add', w: 'POLL', s: 'web' }
  ]);
});

test('a reconnect notice is accepted without a widget and keeps only the known fields', () => {
  assert.deepEqual(
    normaliseClientEvent({ event: 'app_resume', clientId: CLIENT, visitId: VISIT, surface: 'web', widget: 'POLL' }),
    { e: 'app_resume', c: CLIENT, v: VISIT, s: 'web' }
  );
});
