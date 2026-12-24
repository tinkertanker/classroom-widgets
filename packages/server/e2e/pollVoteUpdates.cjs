// poll:voteUpdate is throttled per poll room (TIME.POLL_VOTE_UPDATE_WINDOW):
// the first vote after a quiet window is sent at once, later votes are folded
// into one update at the end of the window. Starts the real AppServer
// in-process on a free port (so it can read room timers) and drives it with
// real socket.io-client sockets. Run with `node e2e/pollVoteUpdates.cjs`
// (run-e2e.js does). Evidence: $CLASSROOM_WIDGETS_TEST_EVIDENCE_DIR/poll-vote-updates.txt.
//
// Failure modes:
// - Every vote is sent to every member again, so K votes cost K*(K+1) messages.
// - The trailing update is dropped, so members are left showing stale totals.
// - A lone vote waits a whole window before anyone sees it.
// - A reset is delayed, or a queued update arrives after it and replaces the
//   zeroed results (students clear their choice on totalVotes 0).
// - Closing the room or the session leaves a timer queued for a dead room.
const assert = require('node:assert/strict');
const path = require('node:path');
const net = require('node:net');
const { mkdirSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { setTimeout: delay } = require('node:timers/promises');
const { io: ioClient } = require('socket.io-client');

const evidence = process.env.CLASSROOM_WIDGETS_TEST_EVIDENCE_DIR
  || path.join(tmpdir(), 'classroom-widgets-test-evidence/poll-vote-updates');
mkdirSync(evidence, { recursive: true });
const lines = [];
const step = message => { lines.push(message); console.log(message); };
const failures = [];
async function check(label, run) {
  try { await run(); step(`PASS ${label}`); }
  catch (error) { failures.push(label); step(`FAIL ${label}: ${error.message}`); }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}
function waitFor(socket, event, predicate = () => true, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const handler = data => {
      if (!predicate(data)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(data);
    };
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timeout waiting for ${event}`));
    }, timeout);
    socket.on(event, handler);
  });
}

let url;
const sockets = [];
async function connect() {
  const socket = ioClient(url, { transports: ['websocket'], reconnection: false, forceNew: true });
  socket.updates = [];
  socket.on('poll:voteUpdate', data => socket.updates.push({ at: performance.now(), data }));
  sockets.push(socket);
  await waitFor(socket, 'connect');
  return socket;
}
async function classWithPoll(students, widgetId) {
  const teacher = await connect();
  const created = await teacher.timeout(5000).emitWithAck('session:create', {});
  assert.equal(created.success, true);
  const code = created.code;
  assert.equal((await teacher.timeout(5000).emitWithAck('session:createRoom', { sessionCode: code, roomType: 'poll', widgetId })).success, true);
  const active = waitFor(teacher, 'session:widgetStateChanged', d => d.widgetId === widgetId && d.isActive);
  teacher.emit('session:updateWidgetState', { sessionCode: code, roomType: 'poll', widgetId, isActive: true });
  await active;
  const polled = waitFor(teacher, 'poll:stateUpdate', d => d.widgetId === widgetId);
  teacher.emit('session:poll:update', { sessionCode: code, widgetId, pollData: { question: 'Q', options: ['a', 'b', 'c', 'd'] } });
  await polled;
  const joined = [];
  for (let i = 0; i < students; i++) {
    const socket = await connect();
    const done = waitFor(socket, 'session:joined');
    socket.emit('session:join', { code, name: `S${i}`, studentId: socket.id });
    assert.equal((await done).success, true);
    joined.push(socket);
  }
  return { teacher, code, students: joined, widgetId };
}
const vote = (socket, code, widgetId, optionIndex) => {
  const confirmed = waitFor(socket, 'session:poll:voteConfirmed', d => d.widgetId === widgetId);
  socket.emit('session:poll:vote', { sessionCode: code, widgetId, optionIndex });
  return confirmed;
};
const last = socket => socket.updates.at(-1)?.data;

(async () => {
  const port = await freePort();
  process.env.PORT = String(port);
  process.env.NODE_ENV = 'development';
  process.env.LOG_LEVEL = process.env.LOG_LEVEL || 'error';
  const AppServer = require('../src/server.js');
  const { TIME } = require('../src/config/constants');
  const WINDOW = TIME.POLL_VOTE_UPDATE_WINDOW;
  const app = new AppServer();
  const originalLog = console.log;
  console.log = () => {};
  await app.start();
  console.log = originalLog;
  url = `http://127.0.0.1:${port}`;
  const { sessionManager } = app;
  const pollRoom = (code, widgetId) => sessionManager.getSession(code)?.getRoom('poll', widgetId);

  try {
    const K = 40;
    const burst = await classWithPoll(K, 'p-burst');

    await check(`a burst of ${K} votes ends with every member holding the final totals, in far fewer updates`, async () => {
      const replies = await Promise.all(burst.students.map((s, i) => vote(s, burst.code, burst.widgetId, i % 4)));
      assert.ok(replies.every(r => r.success), 'every vote is confirmed');
      await delay(WINDOW * 3);
      const expected = { votes: { 0: 10, 1: 10, 2: 10, 3: 10 }, totalVotes: K, widgetId: burst.widgetId };
      for (const member of [burst.teacher, ...burst.students]) assert.deepEqual(last(member), expected);
      const updates = burst.teacher.updates;
      const span = updates.at(-1).at - updates[0].at;
      // One update per window at most, plus the leading one; allow 20% delivery jitter.
      const allowed = 1 + Math.floor(span / (WINDOW * 0.8));
      step(`  ${K} votes -> ${updates.length} updates per member over ${Math.round(span)} ms (allowed ${allowed}); was ${K} per member`);
      assert.ok(updates.length < K, `${updates.length} updates for ${K} votes`);
      assert.ok(updates.length <= allowed, `${updates.length} updates in ${Math.round(span)} ms`);
    });

    await check('a lone vote after a quiet window reaches the room without waiting for the window', async () => {
      const small = await classWithPoll(2, 'p-lone');
      await vote(small.students[0], small.code, small.widgetId, 1);
      await delay(WINDOW * 2);
      const before = small.teacher.updates.length;
      const sentAt = performance.now();
      const seen = waitFor(small.teacher, 'poll:voteUpdate', d => d.totalVotes === 2);
      await vote(small.students[1], small.code, small.widgetId, 2);
      await seen;
      const latency = performance.now() - sentAt;
      step(`  lone vote reached the teacher in ${Math.round(latency)} ms (window ${WINDOW} ms)`);
      assert.equal(small.teacher.updates.length, before + 1);
      assert.ok(latency < WINDOW, `lone vote took ${Math.round(latency)} ms`);
    });

    await check('a reset is sent at once and no queued vote update follows it', async () => {
      const c = await classWithPoll(6, 'p-reset');
      await vote(c.students[0], c.code, c.widgetId, 0);
      // Inside the window opened by that vote: these queue a trailing update.
      await Promise.all(c.students.slice(1).map((s, i) => vote(s, c.code, c.widgetId, i % 4)));
      assert.ok(pollRoom(c.code, c.widgetId).pendingVoteUpdate, 'a trailing update is queued before the reset');
      const resetAt = performance.now();
      const zeroed = waitFor(c.teacher, 'poll:voteUpdate', d => d.totalVotes === 0);
      c.teacher.emit('session:reset', { sessionCode: c.code, widgetId: c.widgetId });
      await zeroed;
      const latency = performance.now() - resetAt;
      await delay(WINDOW * 3);
      for (const member of [c.teacher, ...c.students]) {
        assert.deepEqual(last(member), { votes: {}, totalVotes: 0, widgetId: c.widgetId });
      }
      step(`  reset reached the teacher in ${Math.round(latency)} ms; nothing followed it`);
      assert.ok(latency < WINDOW, `reset took ${Math.round(latency)} ms`);
      // Students may vote again, and that first vote is sent at once.
      const again = waitFor(c.teacher, 'poll:voteUpdate', d => d.totalVotes === 1);
      await vote(c.students[0], c.code, c.widgetId, 3);
      await again;
    });

    await check('closing the room or the session clears a queued vote update', async () => {
      const roomCase = await classWithPoll(3, 'p-close');
      await Promise.all(roomCase.students.map((s, i) => vote(s, roomCase.code, roomCase.widgetId, i)));
      const room = pollRoom(roomCase.code, roomCase.widgetId);
      assert.ok(room.voteUpdateTimer, 'the room has a window open before it closes');
      const closed = waitFor(roomCase.teacher, 'session:roomClosed', d => d.widgetId === roomCase.widgetId);
      roomCase.teacher.emit('session:closeRoom', { sessionCode: roomCase.code, roomType: 'poll', widgetId: roomCase.widgetId });
      await closed;
      assert.equal(room.voteUpdateTimer, null, 'room close clears the timer');

      const sessionCase = await classWithPoll(3, 'p-end');
      await Promise.all(sessionCase.students.map((s, i) => vote(s, sessionCase.code, sessionCase.widgetId, i)));
      const room2 = pollRoom(sessionCase.code, sessionCase.widgetId);
      assert.ok(room2.voteUpdateTimer, 'the room has a window open before the session ends');
      const ended = waitFor(sessionCase.students[0], 'session:closed');
      sessionCase.teacher.emit('session:close', { sessionCode: sessionCase.code });
      await ended;
      assert.equal(room2.voteUpdateTimer, null, 'session close clears the timer');
    });
  } catch (error) {
    failures.push('setup');
    step(`FAIL ${error.stack || error}`);
  } finally {
    step(failures.length ? `RESULT FAIL: ${failures.join('; ')}` : 'RESULT PASS: poll vote updates are throttled per room');
    writeFileSync(path.join(evidence, 'poll-vote-updates.txt'), lines.join('\n') + '\n');
    for (const socket of sockets) socket.disconnect();
    process.exit(failures.length ? 1 : 0);
  }
})();
