// Drive the real student app through networks that break the WebSocket, and
// check that choosing a transport never costs a student the join.
// Failure modes:
// - a device that never had a working WebSocket stops starting on polling;
// - a device whose WebSocket worked does not start on it next time;
// - on a network that hangs the WebSocket (here with slow polling too), the
//   WebSocket attempt plus backoff eats the join form's 15 s deadline;
// - after a hang, the client keeps (or falls back to) the hung WebSocket for
//   the next Join click or reconnect;
// - a reconnect leaves a duplicate participant or a vote that never lands;
// - a WebSocket that is accepted and then closed, or that sends the Engine.IO
//   handshake and then closes or stalls before the Socket.IO namespace
//   connect, is not given up on within one short attempt;
// - once the network works again, the same page does not go back to starting
//   on the WebSocket (forget, relearn, then join again).
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { io } from 'socket.io-client';
import { chromium } from 'playwright-core';
import { createStepLog, prepareEvidence, startStack, waitUntil } from './harness.mjs';

const JOIN_DEADLINE_MS = 15000; // packages/student/App.tsx
const SLOW_POLL_MS = 1500;
const KEY = 'classroom-widgets:student-websocket-ok';
const shots = ['cold', 'warm', 'hang-join', 'retry', 'after-reconnect', 'relearned', 'closed', 'greet-close', 'greet-stall'];
const evidence = prepareEvidence('student-transport', ['student-transport.txt', ...shots.map(name => `${name}.png`)]);
const { step, write, check, failures } = createStepLog(join(evidence, 'student-transport.txt'));
let stack, browser, host;

try {
  stack = await startStack();
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  host = io(stack.serverUrl, { transports: ['websocket'] });
  await new Promise(resolve => host.once('connect', resolve));
  const session = await host.timeout(5000).emitWithAck('session:create', {});
  assert.equal(session.success, true);
  const code = session.code;
  const created = await host.timeout(5000).emitWithAck('session:createRoom', { sessionCode: code, roomType: 'poll', widgetId: 'poll-a' });
  assert.equal(created.success, true);
  host.emit('session:poll:update', { sessionCode: code, widgetId: 'poll-a', pollData: { question: 'Which transport?', options: ['Alpha', 'Beta'] } });
  host.emit('session:updateWidgetState', { sessionCode: code, roomType: 'poll', widgetId: 'poll-a', isActive: true });
  let participants = 0;
  host.on('session:participantUpdate', update => { participants = update.count; });

  // network.websocket: 'pass' | 'hang' (accepted, never answered) | 'close'
  // (accepted, then closed) | 'greet-close' / 'greet-stall' (a valid Engine.IO
  // open packet, then closed / silent, as a proxy that drops the connection);
  // network.slowPolling delays every polling request by SLOW_POLL_MS.
  const network = { websocket: 'pass', slowPolling: false };
  const counts = { polling: 0, websockets: 0 };
  const newStudent = async () => {
    const context = await browser.newContext({ viewport: { width: 900, height: 800 } });
    // Chromium's offline emulation neither closes an open WebSocket nor fails a
    // long-poll already in flight; break both, as a dropped connection would.
    await context.addInitScript(() => {
      const NativeWebSocket = window.WebSocket;
      const sockets = [];
      window.WebSocket = class extends NativeWebSocket {
        constructor(...args) {
          super(...args);
          if (String(args[0]).includes('/socket.io/')) sockets.push(this);
        }
      };
      const requests = new Set();
      const open = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function (method, url, ...rest) {
        this.socketIo = String(url).includes('/socket.io/');
        return open.call(this, method, url, ...rest);
      };
      const send = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.send = function (...args) {
        if (this.socketIo) requests.add(this);
        this.addEventListener('loadend', () => requests.delete(this));
        return send.apply(this, args);
      };
      window.dropTransports = () => {
        sockets.forEach(socket => socket.close());
        requests.forEach(request => request.abort());
      };
    });
    await context.routeWebSocket(/\/socket\.io\//, route => {
      counts.websockets++;
      if (network.websocket === 'pass') route.connectToServer();
      else if (network.websocket === 'close') route.close({ code: 1006 }).catch(() => {});
      else if (network.websocket.startsWith('greet-')) {
        route.send(`0${JSON.stringify({ sid: `fake${counts.websockets}`, upgrades: [], pingInterval: 25000, pingTimeout: 20000, maxPayload: 1000000 })}`);
        if (network.websocket === 'greet-close') setTimeout(() => route.close({ code: 1006 }).catch(() => {}), 50);
      }
    });
    await context.route(/\/socket\.io\/.*transport=polling/, async route => {
      counts.polling++;
      if (network.slowPolling) await delay(SLOW_POLL_MS);
      await route.continue().catch(() => {});
    });
    const page = await context.newPage();
    await page.goto(stack.studentUrl);
    // Vite compiles the student app on the first visit, which is slow on a busy machine.
    await page.locator('#name').waitFor({ timeout: 90000 });
    return { context, page };
  };
  const remembered = page => page.evaluate(key => localStorage.getItem(key), KEY);
  const joinSession = async (page, name) => {
    const before = { ...counts };
    const started = Date.now();
    await page.locator('#name').fill(name);
    await page.locator('#code').fill(code);
    await page.getByRole('button', { name: 'Join Session' }).click();
    await page.getByText('Which transport?').waitFor({ timeout: JOIN_DEADLINE_MS + 5000 });
    const ms = Date.now() - started;
    assert.equal(await page.getByText('Could not connect to the session').count(), 0);
    return { ms, polling: counts.polling - before.polling, websockets: counts.websockets - before.websockets };
  };
  const leave = async page => {
    await page.getByRole('button', { name: 'Leave Session' }).click();
    await page.getByRole('button', { name: 'Join Session' }).waitFor();
    await page.getByText('Which transport?').waitFor({ state: 'detached' });
    await waitUntil(() => participants === 0, 'the teacher sees the student leave', { tries: 200, interval: 100 });
  };

  const { context, page } = await newStudent();
  await check('a device with no working WebSocket yet starts on polling, then remembers the upgrade', async () => {
    const cost = await joinSession(page, 'Transport student');
    step(`cold join: ${JSON.stringify(cost)}`);
    assert.ok(cost.polling > 0);
    await waitUntil(async () => await remembered(page) === '1', 'the WebSocket upgrade is remembered', { tries: 100, interval: 100 });
    await page.screenshot({ path: join(evidence, 'cold.png') });
  });
  await check('once a WebSocket worked, the next join starts on it', async () => {
    await leave(page);
    const cost = await joinSession(page, 'Transport student');
    step(`warm join: ${JSON.stringify(cost)}`);
    assert.equal(cost.polling, 0);
    assert.equal(cost.websockets, 1);
    await page.screenshot({ path: join(evidence, 'warm.png') });
  });
  await check(`a hung WebSocket with ${SLOW_POLL_MS} ms polling still joins inside the ${JOIN_DEADLINE_MS / 1000} s deadline`, async () => {
    await leave(page);
    Object.assign(network, { websocket: 'hang', slowPolling: true });
    const cost = await joinSession(page, 'Transport student');
    step(`hung WebSocket join: ${JSON.stringify(cost)}`);
    assert.ok(cost.ms < JOIN_DEADLINE_MS, `join took ${cost.ms} ms`);
    assert.ok(cost.polling > 0);
    assert.equal(await remembered(page), null);
    await page.screenshot({ path: join(evidence, 'hang-join.png') });
  });
  await check('after a hang, a manual retry starts on polling and never waits on the WebSocket', async () => {
    await leave(page);
    const cost = await joinSession(page, 'Transport student');
    step(`retry after hang: ${JSON.stringify(cost)}`);
    assert.ok(cost.ms < JOIN_DEADLINE_MS / 2, `retry took ${cost.ms} ms`);
    await page.screenshot({ path: join(evidence, 'retry.png') });
  });
  await check('a later reconnect rejoins once over polling and the vote lands', async () => {
    await context.setOffline(true);
    await page.evaluate(() => window.dropTransports());
    await page.getByText('Connection lost. Waiting to reconnect…').waitFor({ timeout: 10000 });
    const started = Date.now();
    await context.setOffline(false);
    await page.getByText('Connection lost. Waiting to reconnect…').waitFor({ state: 'detached', timeout: JOIN_DEADLINE_MS });
    step(`reconnect over the hung network took ${Date.now() - started} ms`);
    await page.getByRole('button', { name: 'Alpha' }).click();
    await page.getByText('Your choice').waitFor({ timeout: 10000 });
    await waitUntil(() => participants === 1, 'exactly one participant after the reconnect', { tries: 600, interval: 100 });
    assert.equal(await remembered(page), null);
    await page.screenshot({ path: join(evidence, 'after-reconnect.png') });
  });
  await check('when the WebSocket works again, the same page relearns it and the next join starts on it', async () => {
    Object.assign(network, { websocket: 'pass', slowPolling: false });
    await leave(page);
    const relearn = await joinSession(page, 'Transport student');
    step(`join on the recovered network: ${JSON.stringify(relearn)}`);
    await waitUntil(async () => await remembered(page) === '1', 'the quick upgrade is remembered', { tries: 100, interval: 100 });
    await leave(page);
    const cost = await joinSession(page, 'Transport student');
    step(`join after relearning: ${JSON.stringify(cost)}`);
    assert.equal(cost.polling, 0);
    assert.equal(cost.websockets, 1);
    await page.screenshot({ path: join(evidence, 'relearned.png') });
  });
  await leave(page);
  await context.close();

  // A device whose WebSocket worked on another network meets this one.
  const warmStudent = async () => {
    const student = await newStudent();
    await student.page.evaluate(key => localStorage.setItem(key, '1'), KEY);
    await student.page.reload();
    await student.page.locator('#name').waitFor();
    return student;
  };
  for (const [mode, slowPolling] of [['greet-close', false], ['greet-stall', true]]) {
    await check(`a WebSocket that sends the Engine.IO handshake then ${mode === 'greet-close' ? 'closes' : `stalls (with ${SLOW_POLL_MS} ms polling)`} joins in time and is forgotten`, async () => {
      Object.assign(network, { websocket: mode, slowPolling });
      const student = await warmStudent();
      const cost = await joinSession(student.page, 'Proxy student');
      step(`${mode} join: ${JSON.stringify(cost)}`);
      assert.ok(cost.ms < JOIN_DEADLINE_MS, `join took ${cost.ms} ms`);
      assert.ok(cost.polling > 0);
      assert.equal(await remembered(student.page), null);
      await leave(student.page);
      const retry = await joinSession(student.page, 'Proxy student');
      step(`${mode} retry: ${JSON.stringify(retry)}`);
      assert.ok(retry.ms < JOIN_DEADLINE_MS / 2, `retry took ${retry.ms} ms`);
      await student.page.screenshot({ path: join(evidence, `${mode}.png`) });
      await leave(student.page);
      await student.context.close();
    });
  }

  await check('a WebSocket that is accepted then closed costs one short attempt and is then forgotten', async () => {
    Object.assign(network, { websocket: 'close', slowPolling: false });
    const closed = await warmStudent();
    const cost = await joinSession(closed.page, 'Closed student');
    step(`accepted-then-closed WebSocket join: ${JSON.stringify(cost)}`);
    // The WebSocket start plus, after falling back, at most the polling upgrade probe
    assert.ok(cost.websockets <= 2, `${cost.websockets} WebSocket attempts`);
    assert.ok(cost.ms < 7000, `join took ${cost.ms} ms`);
    assert.equal(await remembered(closed.page), null);
    await closed.page.screenshot({ path: join(evidence, 'closed.png') });
    await closed.context.close();
  });
  assert.deepEqual(failures, []);
  step('PASS student transport choice never costs the join');
} catch (error) {
  step(`FAIL ${error.stack || error}`);
  process.exitCode = 1;
} finally {
  host?.disconnect();
  await browser?.close();
  await stack?.stop();
  write();
  process.exit();
}
