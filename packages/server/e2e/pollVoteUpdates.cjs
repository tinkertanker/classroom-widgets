// poll:voteUpdate is throttled per poll room (TIME.POLL_VOTE_UPDATE_WINDOW):
// the first vote after a quiet window is sent at once, later votes are folded
// into one update at the end of the window. Starts the real AppServer
// in-process on a free port (so it can read room timers and lengthen the
// window) and drives it with real socket.io-client sockets. Run with
// `node e2e/pollVoteUpdates.cjs` (run-e2e.js does).
// Evidence: $CLASSROOM_WIDGETS_TEST_EVIDENCE_DIR/poll-vote-updates.txt.
//
// The checks assert ordering, counts and final totals only; latencies are
// logged, never asserted, so a loaded machine cannot fail them.
//
// Failure modes:
// - Every vote is sent to every member again, so K votes cost K*(K+1) messages.
// - The trailing update is dropped, so members are left showing stale totals.
// - The queued update names the widgetId the last voter sent (say ["p"]
//   instead of "p"); clients match it strictly and drop everyone's totals.
// - A reset or an options change leaves a queued update that arrives after
//   the zeroed results and replaces them (students clear their choice on 0).
// - Closing the room or the session leaves a queued send that still fires.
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
function waitFor(socket, event, predicate = () => true, timeout = 10000) {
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
// socket.polls holds every poll:voteUpdate and poll:stateUpdate in arrival order.
async function connect() {
  const socket = ioClient(url, { transports: ['websocket'], reconnection: false, forceNew: true });
  socket.polls = [];
  for (const event of ['poll:voteUpdate', 'poll:stateUpdate']) {
    socket.on(event, data => socket.polls.push({ event, at: performance.now(), data }));
  }
  sockets.push(socket);
  await waitFor(socket, 'connect');
  return socket;
}
const updates = socket => socket.polls.filter(p => p.event === 'poll:voteUpdate');
const last = socket => updates(socket).at(-1)?.data;

async function classWithPoll(students, widgetId) {
  const teacher = await connect();
  const created = await teacher.timeout(10000).emitWithAck('session:create', {});
  assert.equal(created.success, true);
  const code = created.code;
  assert.equal((await teacher.timeout(10000).emitWithAck('session:createRoom', { sessionCode: code, roomType: 'poll', widgetId })).success, true);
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
  const confirmed = waitFor(socket, 'session:poll:voteConfirmed');
  socket.emit('session:poll:vote', { sessionCode: code, widgetId, optionIndex });
  return confirmed;
};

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

  // Votes inside one window queue a trailing send. The cancel checks lengthen
  // the window so that queued send exists however slowly the votes arrive,
  // then count calls to it to prove it never fires.
  async function withQueuedSend(c, run) {
    TIME.POLL_VOTE_UPDATE_WINDOW = 5000;
    try {
      await Promise.all(c.students.map((s, i) => vote(s, c.code, c.widgetId, i % 4)));
      const room = pollRoom(c.code, c.widgetId);
      const queued = room.pendingVoteUpdate;
      assert.ok(queued, 'a trailing vote update is queued');
      let fired = 0;
      room.pendingVoteUpdate = () => { fired++; queued(); };
      await run(room);
      await delay(TIME.POLL_VOTE_UPDATE_WINDOW + 500);
      assert.equal(fired, 0, 'the queued vote update was sent');
    } finally {
      TIME.POLL_VOTE_UPDATE_WINDOW = WINDOW;
    }
  }

  try {
    const K = 40;
    const burst = await classWithPoll(K, 'p-burst');

    await check(`a burst of ${K} votes ends with every member holding the final totals, in fewer updates than votes`, async () => {
      const replies = await Promise.all(burst.students.map((s, i) => vote(s, burst.code, burst.widgetId, i % 4)));
      assert.ok(replies.every(r => r.success), 'every vote is confirmed');
      const expected = { votes: { 0: 10, 1: 10, 2: 10, 3: 10 }, totalVotes: K, widgetId: burst.widgetId };
      await waitFor(burst.teacher, 'poll:voteUpdate', d => d.totalVotes === K).catch(() => {});
      await delay(WINDOW * 2);
      for (const member of [burst.teacher, ...burst.students]) assert.deepEqual(last(member), expected);
      const seen = updates(burst.teacher);
      step(`  ${K} votes -> ${seen.length} updates per member over ${Math.round(seen.at(-1).at - seen[0].at)} ms (one per vote before)`);
      assert.ok(seen.length < K, `${seen.length} updates for ${K} votes`);
    });

    await check('a lone vote after a quiet window is sent as exactly one update', async () => {
      const small = await classWithPoll(2, 'p-lone');
      await vote(small.students[0], small.code, small.widgetId, 1);
      await waitFor(small.teacher, 'poll:voteUpdate', d => d.totalVotes === 1);
      await delay(WINDOW * 2);
      const before = updates(small.teacher).length;
      const sentAt = performance.now();
      const seen = waitFor(small.teacher, 'poll:voteUpdate', d => d.totalVotes === 2);
      await vote(small.students[1], small.code, small.widgetId, 2);
      await seen;
      step(`  lone vote reached the teacher in ${Math.round(performance.now() - sentAt)} ms (window ${WINDOW} ms)`);
      await delay(WINDOW * 2);
      assert.equal(updates(small.teacher).length, before + 1);
    });

    await check('the update a vote queues names the room\'s widgetId, not the form the last voter sent', async () => {
      const c = await classWithPoll(6, 'p-id');
      // The array form finds the same room; it comes last so it queues the trailing send.
      await Promise.all(c.students.slice(0, 5).map((s, i) => vote(s, c.code, c.widgetId, i % 4)));
      assert.equal((await vote(c.students[5], c.code, [c.widgetId], 3)).success, true);
      await waitFor(c.teacher, 'poll:voteUpdate', d => d.totalVotes === 6).catch(() => {});
      await delay(WINDOW * 2);
      for (const member of [c.teacher, ...c.students]) {
        for (const { data } of updates(member)) assert.equal(data.widgetId, c.widgetId, `update named ${JSON.stringify(data.widgetId)}`);
        assert.equal(last(member).totalVotes, 6);
      }
    });

    await check('a reset cancels the queued update: nothing follows the zeroed totals until the next vote', async () => {
      const c = await classWithPoll(6, 'p-reset');
      let zeroAt = -1;
      await withQueuedSend(c, async () => {
        const zeroed = waitFor(c.teacher, 'poll:voteUpdate', d => d.totalVotes === 0);
        c.teacher.emit('session:reset', { sessionCode: c.code, widgetId: c.widgetId });
        await zeroed;
        zeroAt = updates(c.teacher).length;
      });
      for (const member of [c.teacher, ...c.students]) {
        assert.deepEqual(last(member), { votes: {}, totalVotes: 0, widgetId: c.widgetId });
      }
      assert.equal(updates(c.teacher).length, zeroAt, 'an update arrived after the reset');
      // Students may vote again, and the next update carries only that vote.
      const again = waitFor(c.teacher, 'poll:voteUpdate', d => d.totalVotes === 1);
      await vote(c.students[0], c.code, c.widgetId, 3);
      await again;
      assert.equal(updates(c.teacher)[zeroAt].data.totalVotes, 1);
    });

    await check('new options cancel the queued update: nothing follows the new poll\'s zero results', async () => {
      const c = await classWithPoll(6, 'p-options');
      let afterState = -1;
      await withQueuedSend(c, async () => {
        const replaced = waitFor(c.teacher, 'poll:stateUpdate', d => d.pollData?.options?.length === 2);
        c.teacher.emit('session:poll:update', { sessionCode: c.code, widgetId: c.widgetId, pollData: { question: 'Q2', options: ['yes', 'no'] } });
        assert.equal((await replaced).results.totalVotes, 0);
        afterState = c.teacher.polls.length;
      });
      assert.equal(c.teacher.polls.length, afterState, 'a poll event arrived after the new options');
      assert.equal(c.teacher.polls.at(-1).event, 'poll:stateUpdate');
    });

    await check('closing the room drops its queued update', async () => {
      const c = await classWithPoll(4, 'p-close');
      await withQueuedSend(c, async room => {
        const closed = waitFor(c.teacher, 'session:roomClosed', d => d.widgetId === c.widgetId);
        c.teacher.emit('session:closeRoom', { sessionCode: c.code, roomType: 'poll', widgetId: c.widgetId });
        await closed;
        assert.equal(room.voteUpdateTimer, null, 'room close leaves the timer running');
      });
    });

    await check('ending the session drops its queued update', async () => {
      const c = await classWithPoll(4, 'p-end');
      await withQueuedSend(c, async room => {
        const ended = waitFor(c.students[0], 'session:closed');
        c.teacher.emit('session:close', { sessionCode: c.code });
        await ended;
        assert.equal(room.voteUpdateTimer, null, 'session close leaves the timer running');
      });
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
