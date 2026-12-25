// Real student UI + server regression for PR #267. Run from the repository:
// CHROME_BIN=/path/to/chrome pnpm --filter @classroom-widgets/teacher e2e:student-recovery
// Evidence: $CLASSROOM_WIDGETS_TEST_EVIDENCE_DIR/student-recovery.txt.
// Failure modes: an acknowledgment from another feedback card changes its
// reset epoch; reconnect resurrects cleared feedback or drops valid feedback;
// an activity card retains a score/reveal/reset it missed while disconnected;
// a reconnect sends session:join more than once, a second drop during the
// rejoin ejects the student, or a card stays for a room the teacher closed
// (while the student was offline, or straight after creating it).
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { io } from 'socket.io-client';
import { chromium } from 'playwright-core';
import { createStepLog, prepareEvidence, startStack, waitUntil } from './harness.mjs';

const evidence = prepareEvidence('student-recovery', ['student-recovery.txt']);
const { step, write, check, failures } = createStepLog(join(evidence, 'student-recovery.txt'));
let stack, browser, host;
const latest = new Map();

try {
  stack = await startStack();
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  host = io(stack.serverUrl, { transports: ['websocket'] });
  await new Promise(resolve => host.once('connect', resolve));
  host.on('rtfeedback:dataUpdate', data => latest.set(data.widgetId, data));
  const session = await host.timeout(5000).emitWithAck('session:create', {});
  assert.equal(session.success, true);
  const sessionCode = session.code;
  const send = (event, widgetId, data = {}) => host.emit(event, { sessionCode, widgetId, ...data });
  const room = async (roomType, widgetId) => {
    const result = await host.timeout(5000).emitWithAck('session:createRoom', { sessionCode, roomType, widgetId });
    assert.equal(result.success, true);
    send('session:updateWidgetState', widgetId, { roomType, isActive: true });
  };
  await room('rtfeedback', 'feedback-a');
  await room('rtfeedback', 'feedback-b');
  // Distinct epochs expose cross-card acknowledgments; identical epochs hide it.
  send('session:rtfeedback:reset', 'feedback-b');
  await room('activity', 'activity-a');
  send('session:activity:update', 'activity-a', { activity: {
    type: 'code-fill-blank', title: 'Recovery activity',
    items: [{ id: 'item-0', content: 'moon' }],
    targets: [{ id: 'blank-0', accepts: ['item-0'] }],
    uiRecipe: [{ id: 'input', type: 'text-input', props: { targetId: 'blank-0', placeholder: 'Recovery answer' } }]
  } });
  const context = await browser.newContext();
  // Chromium's offline emulation does not close an already-open WebSocket.
  // Close the real transport too, as a broken network connection would.
  await context.addInitScript(() => {
    const NativeWebSocket = window.WebSocket;
    const sockets = [];
    window.WebSocket = class extends NativeWebSocket {
      constructor(...args) {
        super(...args);
        if (String(args[0]).includes('/socket.io/')) sockets.push(this);
      }
      // dropAfterJoin loses the reply to the next join, as a second drop would
      send(data) {
        super.send(data);
        if (window.dropAfterJoin && String(data).includes('"session:join"')) {
          window.dropAfterJoin = false;
          this.close();
        }
      }
    };
    window.dropTransports = () => sockets.forEach(socket => socket.close());
  });
  const student = await context.newPage();
  // Every session:join the page sends, over WebSocket or a polling POST
  let joinsSent = 0;
  const countJoins = payload => {
    joinsSent += String(payload).split('\x1e').filter(packet => /^42\d*\["session:join"/.test(packet)).length;
  };
  student.on('websocket', ws => ws.on('framesent', ({ payload }) => countJoins(payload)));
  student.on('request', request => {
    if (request.url().includes('/socket.io/') && request.method() === 'POST') countJoins(request.postData());
  });
  await student.goto(stack.studentUrl);
  await student.locator('#name').fill('Ada');
  await student.locator('#code').fill(sessionCode);
  await student.getByRole('button', { name: 'Join Session' }).click();
  await waitUntil(async () => await student.getByRole('slider').count() === 2, 'two feedback cards appear', { interval: 100 });
  await student.getByPlaceholder('Recovery answer').waitFor();
  step('Student joined with two feedback cards and an editable activity');
  // Cards are newest first: B then A.
  const submit = async (index, value) => {
    const slider = student.getByRole('slider').nth(index);
    await slider.scrollIntoViewIfNeeded();
    const box = await slider.boundingBox();
    await student.mouse.click(box.x + (value === 1 ? 2 : box.width - 2), box.y + box.height / 2);
    assert.equal(await slider.inputValue(), String(value));
    await delay(200);
  };
  await submit(1, 1);
  await submit(0, 5);
  await waitUntil(() => latest.get('feedback-a')?.totalResponses === 1 && latest.get('feedback-b')?.totalResponses === 1,
    'both feedback submissions accepted', { interval: 100 });
  await context.setOffline(true);
  await student.evaluate(() => window.dropTransports());
  await waitUntil(() => latest.get('feedback-a')?.totalResponses === 0 && latest.get('feedback-b')?.totalResponses === 0,
    'disconnect removes both feedback values and notifies teacher', { interval: 100 });
  const joinsBeforeReconnect = joinsSent;
  await context.setOffline(false);
  await check('two feedback cards replay their own confirmed values after reconnect', async () => {
    await waitUntil(() => latest.get('feedback-a')?.totalResponses === 1 && latest.get('feedback-b')?.totalResponses === 1,
      'both feedback values should be replayed', { interval: 100 });
    assert.deepEqual(latest.get('feedback-a').understanding, [1, 0, 0, 0, 0, 0, 0, 0, 0]);
    assert.deepEqual(latest.get('feedback-b').understanding, [0, 0, 0, 0, 0, 0, 0, 0, 1]);
  });
  await check('a reconnect sends session:join once', async () => {
    await delay(1500);
    assert.equal(joinsSent - joinsBeforeReconnect, 1);
    await student.getByText(`Connected to session ${sessionCode}`).first().waitFor();
  });
  await check('a room the teacher closed while the student was offline is gone after the rejoin', async () => {
    const pollCards = student.locator('[data-room-type="poll"]');
    await room('poll', 'poll-closed-offline');
    await waitUntil(async () => await pollCards.count() === 1, 'poll card appears', { interval: 100 });
    await context.setOffline(true);
    await student.evaluate(() => window.dropTransports());
    await delay(300);
    host.emit('session:closeRoom', { sessionCode, roomType: 'poll', widgetId: 'poll-closed-offline' });
    await delay(300);
    await context.setOffline(false);
    await student.getByText(`Connected to session ${sessionCode}`).first().waitFor();
    await waitUntil(async () => await pollCards.count() === 0, 'the closed poll card is removed after the rejoin', { interval: 100 });
  });

  await check('a second drop while the rejoin is in flight does not eject the student', async () => {
    const joinsBefore = joinsSent;
    // The rejoin may go over WebSocket (cut by dropAfterJoin) or a polling
    // POST (aborted here); either way it gets no reply
    let pollingJoinLost = false;
    const losePollingJoin = route => {
      const request = route.request();
      if (!pollingJoinLost && request.method() === 'POST' && /"session:join"/.test(request.postData() || '')) {
        pollingJoinLost = true;
        return route.abort('failed');
      }
      return route.continue();
    };
    await student.route('**/socket.io/**', losePollingJoin);
    await context.setOffline(true);
    await student.evaluate(() => { window.dropAfterJoin = true; window.dropTransports(); });
    await delay(300);
    await context.setOffline(false);
    await waitUntil(() => joinsSent > joinsBefore, 'the rejoin is sent', { interval: 100 });
    await waitUntil(async () => pollingJoinLost || !(await student.evaluate(() => window.dropAfterJoin)),
      'the rejoin was interrupted', { interval: 100 });
    await student.unroute('**/socket.io/**', losePollingJoin);
    await student.evaluate(() => { window.dropAfterJoin = false; });
    await context.setOffline(true);
    await student.evaluate(() => window.dropTransports());
    await delay(6500);
    const joinsWhileOffline = joinsSent;
    await context.setOffline(false);
    await waitUntil(() => joinsSent > joinsWhileOffline, 'the next connection joins again', { interval: 100 });
    await student.getByText(`Connected to session ${sessionCode}`).first().waitFor();
    assert.equal(await student.getByText("couldn't reconnect").count(), 0);
    assert.equal(await student.getByRole('slider').count(), 2);
  });
  await check('rooms created and closed back to back leave no card behind', async () => {
    const polls = student.locator('[data-room-type="poll"]');
    for (let i = 0; i < 10; i++) {
      host.emit('session:createRoom', { sessionCode, roomType: 'poll', widgetId: `burst-${i}` }, () => {});
      host.emit('session:closeRoom', { sessionCode, roomType: 'poll', widgetId: `burst-${i}` });
    }
    await host.timeout(5000).emitWithAck('session:createRoom', { sessionCode, roomType: 'poll', widgetId: 'burst-marker' });
    await waitUntil(async () => await polls.count() === 1, 'only the marker poll card remains', { interval: 100 });
    host.emit('session:closeRoom', { sessionCode, roomType: 'poll', widgetId: 'burst-marker' });
    await waitUntil(async () => await polls.count() === 0, 'the marker card is removed', { interval: 100 });
  });

  await student.getByPlaceholder('Recovery answer').fill('wrong');
  await student.getByRole('button', { name: 'Check Answers' }).click();
  await student.getByText('Score: 0 / 1', { exact: true }).waitFor();
  send('session:activity:reveal', 'activity-a', { reveal: true });
  await student.getByText('Correct answer: moon', { exact: true }).waitFor();
  await context.setOffline(true);
  await student.evaluate(() => window.dropTransports());
  await delay(500);
  send('session:activity:reset', 'activity-a');
  send('session:rtfeedback:reset', 'feedback-b');
  await context.setOffline(false);
  await check('reconnect clears activity results and reveal after a missed teacher reset', async () => {
    await waitUntil(async () => await student.getByText('Score: 0 / 1', { exact: true }).count() === 0,
      'stale score should disappear', { interval: 100 });
    assert.equal(await student.getByText('Correct answer: moon', { exact: true }).count(), 0);
    assert.equal(await student.getByPlaceholder('Recovery answer').isEnabled(), true);
    await student.getByPlaceholder('Recovery answer').fill('moon');
    await student.getByRole('button', { name: 'Check Answers' }).click();
    await student.getByText('Score: 1 / 1', { exact: true }).waitFor();
  });
  await check('feedback cleared while offline is not resurrected', async () => {
    await delay(1000);
    assert.equal(latest.get('feedback-b').totalResponses, 0);
  });
  await check('a replay chosen before a clear is refused, while a fresh choice is still counted', async () => {
    const late = io(stack.serverUrl, { transports: ['websocket'] });
    try {
      await new Promise(resolve => late.once('connect', resolve));
      late.emit('session:join', { code: sessionCode, name: 'Cy' });
      await new Promise(resolve => late.once('session:joined', resolve));
      const stateReply = new Promise(resolve => late.once('rtfeedback:stateUpdate', resolve));
      late.emit('rtfeedback:requestState', { sessionCode, widgetId: 'feedback-a' });
      const { resetEpoch } = await stateReply;
      assert.equal(typeof resetEpoch, 'number');
      send('session:rtfeedback:reset', 'feedback-a');
      await delay(300);
      const before = latest.get('feedback-a').totalResponses;
      const reply = new Promise(resolve => late.once('session:rtfeedback:submitted', resolve));
      late.emit('session:rtfeedback:submit', { sessionCode, widgetId: 'feedback-a', value: 4, resetEpoch, replay: true });
      const response = await reply;
      assert.equal(response.success, false);
      assert.equal(response.stale, true);
      assert.equal(response.resetEpoch, resetEpoch + 1);
      await delay(500);
      assert.equal(latest.get('feedback-a').totalResponses, before);
      // A value the student has just chosen is still counted when the clear
      // notification has not reached them yet
      const accepted = new Promise(resolve => late.once('session:rtfeedback:submitted', resolve));
      late.emit('session:rtfeedback:submit', { sessionCode, widgetId: 'feedback-a', value: 4 });
      assert.equal((await accepted).success, true);
      await waitUntil(() => latest.get('feedback-a').totalResponses === before + 1, 'fresh value counted', { interval: 100 });
    } finally { late.disconnect(); }
  });
  await room('poll', 'poll-a');
  send('session:poll:update', 'poll-a', { pollData: { question: 'Original poll', options: ['Old A', 'Old B'] } });
  await student.getByText('Old A', { exact: true }).click();
  await student.getByText('Your choice', { exact: true }).waitFor();
  await context.setOffline(true);
  await student.evaluate(() => window.dropTransports());
  send('session:poll:update', 'poll-a', { pollData: { question: 'New poll', options: ['New A', 'New B'] } });
  const voter = io(stack.serverUrl, { transports: ['websocket'] });
  try {
    await new Promise(resolve => voter.once('connect', resolve));
    voter.emit('session:join', { code: sessionCode, name: 'Ben' });
    await new Promise(resolve => voter.once('session:joined', resolve));
    voter.emit('session:poll:vote', { sessionCode, widgetId: 'poll-a', optionIndex: 1 });
    const confirmed = await new Promise(resolve => voter.once('session:poll:voteConfirmed', resolve));
    assert.equal(confirmed.success, true);
  } finally { voter.disconnect(); }
  await context.setOffline(false);
  await check('changed poll allows another vote even when someone voted before reconnect', async () => {
    await student.getByText('New A', { exact: true }).waitFor();
    assert.equal(await student.getByText('Your choice', { exact: true }).count(), 0);
    await student.getByText('New A', { exact: true }).click();
    await student.getByText('Your choice', { exact: true }).waitFor();
    await student.getByText('50%', { exact: true }).first().waitFor();
  });
  await check('online option changes unlock voting, while unchanged options preserve the vote', async () => {
    send('session:poll:update', 'poll-a', { pollData: { question: 'Same options', options: ['New A', 'New B'] } });
    await student.getByText('Same options', { exact: true }).waitFor();
    assert.equal(await student.getByText('Your choice', { exact: true }).count(), 1);
    send('session:poll:update', 'poll-a', { pollData: { question: 'Third poll', options: ['Third A', 'Third B'] } });
    await student.getByText('Third A', { exact: true }).click();
    await student.getByText('Your choice', { exact: true }).waitFor();
    await student.getByText('100%', { exact: true }).waitFor();
  });

  // Questions after a reconnect. Failure modes: the card rereads the list more
  // than once per rejoin; the server resends a list the student already holds;
  // a question asked while the student was offline never shows.
  await room('questions', 'questions-a');
  const asker = io(stack.serverUrl, { transports: ['websocket'] });
  await new Promise(resolve => asker.once('connect', resolve));
  asker.emit('session:join', { code: sessionCode, name: 'Dee' });
  await new Promise(resolve => asker.once('session:joined', resolve));
  const ask = async (question) => {
    const reply = await asker.timeout(5000).emitWithAck('session:questions:submit',
      { sessionCode, widgetId: 'questions-a', question, studentName: 'Dee' });
    assert.equal(reply.success, true);
  };
  await ask('Why is the sky blue?');
  await student.getByText('Why is the sky blue?', { exact: true }).waitFor();
  // Socket.IO packets the page sends and receives, over WebSocket or polling
  const frames = { sent: [], received: [] };
  student.on('websocket', ws => {
    ws.on('framesent', ({ payload }) => frames.sent.push(String(payload)));
    ws.on('framereceived', ({ payload }) => frames.received.push(String(payload)));
  });
  student.on('request', request => {
    if (request.url().includes('/socket.io/') && request.method() === 'POST') frames.sent.push(request.postData() || '');
  });
  student.on('response', response => {
    if (response.url().includes('/socket.io/') && response.request().method() === 'GET') {
      response.text().then(body => frames.received.push(body), () => {});
    }
  });
  // What one reconnect cost: drop the transport, come back, let it settle.
  const reconnect = async (whileOffline = async () => {}) => {
    await context.setOffline(true);
    await student.evaluate(() => window.dropTransports());
    frames.sent.length = 0;
    frames.received.length = 0;
    await delay(500);
    await whileOffline();
    await context.setOffline(false);
    await waitUntil(() => frames.received.some(frame => frame.includes('"questions:stateUpdate"')),
      'the questions card rereads after the reconnect', { interval: 100 });
    await delay(3000);
    const count = (list, pattern) => list.reduce((n, frame) => n + (frame.match(pattern) || []).length, 0);
    return {
      joins: count(frames.sent, /\["session:join"/g),
      questionReads: count(frames.sent, /\["questions:requestState"/g),
      readsWithRev: count(frames.sent, /\["questions:requestState",\{[^}]*"sinceRev":\d+/g),
      unchanged: count(frames.received, /\["questions:stateUpdate",\{[^}]*"unchanged":true/g),
      fullLists: count(frames.received, /\["questions:stateUpdate",\{[^}]*"questions":\[/g),
    };
  };
  await check('a reconnect that missed nothing gets no question list', async () => {
    const cost = await reconnect();
    step(`reconnect with nothing missed: ${JSON.stringify(cost)}`);
    assert.equal(cost.questionReads, cost.joins);
    assert.equal(cost.readsWithRev, cost.questionReads);
    assert.equal(cost.unchanged, cost.questionReads);
    assert.equal(cost.fullLists, 0);
    assert.equal(await student.getByText('Why is the sky blue?', { exact: true }).count(), 1);
  });
  await check('a question asked while the student was offline shows after the reconnect', async () => {
    const cost = await reconnect(() => ask('Asked during the blip?'));
    step(`reconnect after a missed question: ${JSON.stringify(cost)}`);
    await student.getByText('Asked during the blip?', { exact: true }).waitFor();
    assert.equal(await student.getByText('Why is the sky blue?', { exact: true }).count(), 1);
    assert.ok(cost.fullLists >= 1);
  });
  asker.disconnect();
  assert.deepEqual(failures, []);
} catch (error) {
  step(`FAIL ${error.stack || error}`);
  process.exitCode = 1;
} finally {
  host?.disconnect();
  await browser?.close();
  await stack?.stop();
  write();
}
