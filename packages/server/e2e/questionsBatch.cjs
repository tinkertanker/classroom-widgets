// Batched question delivery (questions:questionsAdded), run against a
// disposable real server: node e2e/questionsBatch.cjs http://localhost:3001
// (run-e2e.js does). Evidence: $CLASSROOM_WIDGETS_TEST_EVIDENCE_DIR/questions-batch.txt.
//
// Failure modes:
// - A batch carries the asker's name or id to students.
// - A student that declared the capability gets a question twice (batch and
//   single) or misses one; an older student stops getting questionAdded; the
//   teacher stops getting each question with its asker.
// - A batch-capable student's revisions arrive out of order or with a gap, for
//   example a questionAnswered sent before the batch holding its question, so
//   the card forgets its rev and every reconnect reloads the whole list.
// - A batch still pending when its room closes is delivered after the close.
const assert = require('node:assert/strict');
const { io } = require('socket.io-client');
const { mkdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { setTimeout: delay } = require('node:timers/promises');

const url = process.argv[2] || 'http://localhost:3001';
const evidence = process.env.CLASSROOM_WIDGETS_TEST_EVIDENCE_DIR
  || path.join(tmpdir(), 'classroom-widgets-test-evidence/questions-batch');
mkdirSync(evidence, { recursive: true });
const lines = [];
const step = message => { lines.push(message); console.log(message); };
const failures = [];
async function check(label, run) {
  try { await run(); step(`PASS ${label}`); }
  catch (error) { failures.push(label); step(`FAIL ${label}: ${error.message}`); }
}
// Enough sockets in the room for the server to coalesce (BATCH_MIN_ROOM_SIZE)
const BATCH_STUDENTS = 59;
const WIDGET = 'q-batch';
const sockets = [];

async function connect() {
  const socket = io(url, { transports: ['websocket'], reconnection: false, forceNew: true });
  socket.inbox = [];
  socket.onAny((event, data) => socket.inbox.push([event, data]));
  sockets.push(socket);
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });
  return socket;
}
async function join(code, name, caps) {
  const socket = await connect();
  const joined = new Promise(resolve => socket.once('session:joined', resolve));
  socket.emit('session:join', { code, name, studentId: socket.id, ...(caps ? { caps } : {}) });
  assert.equal((await joined).success, true, `${name} could not join`);
  return socket;
}
const ask = async (socket, code, question) => {
  const reply = await socket.timeout(5000).emitWithAck('session:questions:submit',
    { sessionCode: code, widgetId: WIDGET, question, studentName: 'Asker Name' });
  assert.equal(reply.success, true, `ask: ${JSON.stringify(reply.error)}`);
  return reply.questionId;
};
async function until(label, predicate) {
  for (let i = 0; i < 100; i++) {
    if (predicate()) return;
    await delay(50);
  }
  assert.fail(`Timed out: ${label}`);
}
// The revisions a student saw, in arrival order, from every questions event
const revisions = socket => socket.inbox.flatMap(([event, data]) => {
  if (data?.widgetId !== WIDGET) return [];
  if (event === 'questions:questionsAdded') return data.questions.map(q => q.rev);
  if (event.startsWith('questions:') && typeof data.rev === 'number') return [data.rev];
  return [];
});
const added = socket => socket.inbox.flatMap(([event, data]) => {
  if (event === 'questions:questionsAdded' && data.widgetId === WIDGET) return data.questions;
  if (event === 'questions:questionAdded' && data.widgetId === WIDGET) return [data];
  return [];
});

(async () => {
  const teacher = await connect();
  const created = await teacher.timeout(5000).emitWithAck('session:create', {});
  const code = created.code;
  const openRoom = async () => {
    const result = await teacher.timeout(5000).emitWithAck('session:createRoom', { sessionCode: code, roomType: 'questions', widgetId: WIDGET });
    assert.equal(result.success, true, `createRoom: ${result.error}`);
    teacher.emit('session:updateWidgetState', { sessionCode: code, roomType: 'questions', widgetId: WIDGET, isActive: true });
  };
  try {
    await openRoom();
    const students = await Promise.all(Array.from({ length: BATCH_STUDENTS }, (_, i) => join(code, `Batch ${i}`, ['questionsBatch'])));
    const legacy = await join(code, 'Older app');
    const everyone = [...students, legacy];
    await delay(300);

    await check('everyone asking at once: batches to capable students, one event per question to the rest', async () => {
      await Promise.all(everyone.map((s, i) => ask(s, code, `Burst question ${i}`)));
      const total = everyone.length;
      await until('every student has every question', () => everyone.every(s => added(s).length >= total));
      await delay(400);
      for (const s of students) {
        const got = added(s);
        assert.equal(got.length, total, 'a capable student got a question twice or missed one');
        assert.equal(s.inbox.filter(([e]) => e === 'questions:questionAdded').length, 0, 'a capable student also got questionAdded');
        for (const q of got) assert.deepEqual(Object.keys(q).sort(), ['answered', 'id', 'rev', 'text', 'timestamp'], 'batch entry keys');
      }
      assert.ok(!JSON.stringify(students[0].inbox).includes('Asker Name'), 'an asker name reached a student');
      const batches = students[0].inbox.filter(([e]) => e === 'questions:questionsAdded').length;
      step(`  ${total} questions reached a capable student in ${batches} batches`);
      assert.ok(batches < total / 2, `only ${total - batches} questions were coalesced`);
      assert.equal(added(legacy).length, total, 'the older student missed questions');
      assert.equal(legacy.inbox.filter(([e]) => e === 'questions:questionsAdded').length, 0, 'the older student got a batch');
      const teacherCopies = teacher.inbox.filter(([e, d]) => e === 'questions:questionAdded' && d.widgetId === WIDGET);
      assert.equal(teacherCopies.length, total, 'the teacher did not get each question once');
      assert.ok(teacherCopies.every(([, d]) => d.studentName === 'Asker Name' && d.studentId), 'the teacher lost the asker');
    });

    await check('an answer right after a pending question arrives after the question, revisions contiguous', async () => {
      for (const s of everyone) s.inbox.length = 0;
      await ask(students[0], code, 'Leading question');
      const questionId = await ask(students[1], code, 'Answered at once');
      teacher.emit('session:questions:markAnswered', { sessionCode: code, widgetId: WIDGET, questionId });
      await until('every student saw the answer', () => everyone.every(s => s.inbox.some(([e]) => e === 'questions:questionAnswered')));
      for (const s of everyone) {
        const revs = revisions(s);
        assert.equal(revs.length, 3, `expected add, add, answer; got ${JSON.stringify(revs)}`);
        assert.ok(revs.every((rev, i) => i === 0 || rev === revs[i - 1] + 1), `revisions not contiguous: ${revs}`);
      }
    });

    await check('a batch pending when the room closes is never delivered after the close', async () => {
      for (const s of everyone) s.inbox.length = 0;
      await ask(students[2], code, 'Before the close');
      await ask(students[3], code, 'Pending at the close');
      teacher.emit('session:closeRoom', { sessionCode: code, roomType: 'questions', widgetId: WIDGET });
      await until('students saw the close', () => students.every(s => s.inbox.some(([e]) => e === 'session:roomClosed')));
      await openRoom();
      await delay(600);
      for (const s of students) {
        const closedAt = s.inbox.findIndex(([e]) => e === 'session:roomClosed');
        const late = s.inbox.slice(closedAt).filter(([e]) => e === 'questions:questionsAdded');
        assert.equal(late.length, 0, `a batch arrived after the close: ${JSON.stringify(late)}`);
      }
    });
  } catch (error) {
    failures.push('setup');
    step(`FAIL ${error.stack || error}`);
  } finally {
    teacher.emit('session:close', { sessionCode: code });
    await delay(100);
    for (const socket of sockets) socket.disconnect();
    step(failures.length ? `RESULT FAIL: ${failures.join('; ')}` : 'RESULT PASS: batched question delivery');
    writeFileSync(path.join(evidence, 'questions-batch.txt'), lines.join('\n') + '\n');
    process.exitCode = failures.length ? 1 : 0;
  }
})();
