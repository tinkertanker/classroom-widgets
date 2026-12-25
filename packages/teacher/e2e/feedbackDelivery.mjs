// #227: only the teacher consumes aggregate feedback; students still need
// submission acknowledgments and genuine pause/resume notifications. The
// student slider must also send values set from the keyboard or a screen
// reader, and a second release straight after the first.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { createStepLog, newTeacherContext, prepareEvidence, startStack } from './harness.mjs';

const evidence = prepareEvidence('feedback-delivery', ['feedback-delivery.txt']);
const { step, write } = createStepLog(join(evidence, 'feedback-delivery.txt'));
let stack;
let browser;

function observe(page) {
  const events = [];
  const record = payload => {
    for (const packet of String(payload).split('\x1e')) {
      const match = packet.match(/^42\d*(\[.*\])$/s);
      if (match) events.push(JSON.parse(match[1]));
    }
  };
  // Keep one log for the entire page lifetime, including teacher reconnection.
  page.on('websocket', ws => ws.on('framereceived', ({ payload }) => record(payload)));
  page.on('response', async response => {
    if (response.url().includes('/socket.io/') && response.url().includes('transport=polling')
      && response.request().method() === 'GET') {
      record(await response.text().catch(() => ''));
    }
  });
  return events;
}

async function waitUntil(predicate, label) {
  for (let i = 0; i < 100; i++) {
    if (predicate()) return;
    await delay(50);
  }
  assert.fail(`Timed out: ${label}`);
}

try {
  stack = await startStack();
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  const teacherContext = await newTeacherContext(browser);
  const teacher = await teacherContext.newPage();
  const teacherEvents = observe(teacher);
  await teacher.goto(stack.teacherUrl);
  await teacher.getByTitle('More widgets (⌘K)').click();
  await teacher.getByRole('textbox', { name: 'Search widgets' }).fill('RT Feedback');
  await teacher.getByRole('dialog').getByText('RT Feedback', { exact: true }).click();
  await teacher.getByRole('button', { name: 'Start RT Feedback' }).click();
  await teacher.getByTitle('Pause feedback').waitFor();
  const code = (await teacher.locator('code').filter({ hasText: /^[A-Z0-9]{6}$/ }).first().textContent()).trim();
  const students = [];
  for (const name of ['Ada', 'Ben', 'Cy']) {
    const page = await browser.newPage();
    const events = observe(page);
    await page.goto(stack.studentUrl);
    await page.locator('#name').fill(name);
    await page.locator('#code').fill(code);
    await page.getByRole('button', { name: 'Join Session' }).click();
    await page.getByRole('slider').waitFor();
    students.push({ page, events });
  }
  const aggregates = () => teacherEvents.filter(([event]) => event === 'rtfeedback:dataUpdate');
  const acknowledgments = student => student.events.filter(([event]) => event === 'session:rtfeedback:submitted');
  const studentDeliveries = () => students.reduce((count, student) =>
    count + student.events.filter(([event]) => event === 'rtfeedback:dataUpdate').length, 0);
  const expectAggregate = async (index, histogram, count) => {
    await waitUntil(() => aggregates().length >= index, `teacher aggregate ${index}`);
    const data = aggregates()[index - 1][1];
    assert.equal(data.totalResponses, count);
    assert.deepEqual(data.understanding, histogram);
    await teacher.getByText(new RegExp(`^RT Feedback\\s*·\\s*${count} responses?$`)).waitFor();
  };
  const submit = async (student, value) => {
    const before = acknowledgments(student).length;
    const slider = student.page.getByRole('slider');
    const box = await slider.boundingBox();
    // Click the track's endpoints, driving the real input/change/mouseup path.
    await student.page.mouse.click(box.x + (value === 1 ? 2 : box.width - 2), box.y + box.height / 2);
    assert.equal(await slider.inputValue(), String(value));
    await waitUntil(() => acknowledgments(student).length === before + 1, 'submission acknowledgment');
    assert.equal(acknowledgments(student).at(-1)[1].success, true);
  };

  await submit(students[0], 1);
  await expectAggregate(1, [1, 0, 0, 0, 0, 0, 0, 0, 0], 1);
  await submit(students[1], 5);
  await expectAggregate(2, [1, 0, 0, 0, 0, 0, 0, 0, 1], 2);
  await submit(students[2], 5);
  await expectAggregate(3, [1, 0, 0, 0, 0, 0, 0, 0, 2], 3);
  step(`Three submissions: teacher aggregates=${aggregates().length}, unused student aggregates=${studentDeliveries()}`);

  await teacher.reload();
  await teacher.getByText(/^RT Feedback\s*·\s*3 responses$/).waitFor();
  await submit(students[0], 5);
  await expectAggregate(4, [0, 0, 0, 0, 0, 0, 0, 0, 3], 3);
  step('PASS reconnected teacher receives replacement score without increasing participant count');

  const feedbackSurface = teacher.locator('.widget-surface', { hasText: 'RT Feedback ·' });
  await feedbackSurface.hover();
  await teacher.getByTitle('Clear all').click();
  await expectAggregate(5, [0, 0, 0, 0, 0, 0, 0, 0, 0], 0);
  await submit(students[1], 1);
  await expectAggregate(6, [1, 0, 0, 0, 0, 0, 0, 0, 0], 1);
  step('PASS clear and subsequent submission reach the teacher');

  await feedbackSurface.hover();
  await teacher.getByTitle('Pause feedback').click();
  for (const { page } of students) {
    await page.getByRole('heading', { name: 'Feedback Paused' }).waitFor();
    assert.equal(await page.getByRole('slider').count(), 0);
  }
  await feedbackSurface.hover();
  await teacher.getByTitle('Start feedback').click();
  for (const { page } of students) await page.getByRole('slider').waitFor();
  await submit(students[0], 1);
  await expectAggregate(7, [2, 0, 0, 0, 0, 0, 0, 0, 0], 2);
  await delay(1000);
  assert.equal(aggregates().length, 7);
  assert.deepEqual(students.map(student => acknowledgments(student).length), [3, 2, 1]);
  step(`Final deliveries: teacher=${aggregates().length}, student acknowledgments=6, unused student aggregates=${studentDeliveries()}`);
  assert.equal(studentDeliveries(), 0, 'students must not receive unused teacher aggregates');
  step('PASS host-only aggregates, student acknowledgments, replacement, reconnect, reset and pause/resume');

  // The slider must send whatever value the student settles on, however they
  // set it. The teacher's last aggregate must hold it and stay there.
  const settlesOn = async (histogram, label) => {
    await waitUntil(() => JSON.stringify(aggregates().at(-1)?.[1].understanding) === JSON.stringify(histogram), label);
    await delay(800);
    assert.deepEqual(aggregates().at(-1)[1].understanding, histogram, `${label}: a later send replaced it`);
  };
  // Ada and Ben hold 1; Cy holds nothing and shows the middle, 3.
  const cySlider = students[2].page.getByRole('slider');
  await cySlider.focus();
  for (let i = 0; i < 10; i++) await students[2].page.keyboard.press('ArrowRight');
  assert.equal(await cySlider.inputValue(), '5');
  await settlesOn([2, 0, 0, 0, 0, 0, 0, 0, 1], 'arrow keys from 3 to 5 reach the teacher');
  step('PASS ten quick arrow-key steps reach the teacher as the final value');

  // Assistive technology sets the value and fires input and change, with no
  // pointer or key events. The native setter bypasses React's value tracker,
  // as the browser does.
  await cySlider.evaluate(input => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '3');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settlesOn([2, 0, 0, 0, 1, 0, 0, 0, 0], 'a screen-reader change to 3 reaches the teacher');
  step('PASS a change without pointer or key events reaches the teacher');

  const adaSlider = students[0].page.getByRole('slider');
  const box = await adaSlider.boundingBox();
  await students[0].page.mouse.click(box.x + box.width - 2, box.y + box.height / 2);
  await students[0].page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  assert.equal(await adaSlider.inputValue(), '3');
  await settlesOn([1, 0, 0, 0, 2, 0, 0, 0, 0], 'a second release right after the first wins');
  step('PASS a second release straight after the first is sent, not dropped');

  // A value still waiting to be sent when the teacher clears must not come
  // back; afterwards, choosing the value the slider last showed is still sent.
  // Ben's slider shows 3, where the restart above put it.
  // Ben's page holds the slider's 200 ms send timer, so the change is still
  // pending when the clear reaches him; the timer is released only after.
  const ben = students[1];
  const benSlider = ben.page.getByRole('slider');
  await ben.page.evaluate(() => {
    const { setTimeout: nativeSet, clearTimeout: nativeClear } = window;
    const held = new Map();
    let nextId = -1;
    window.setTimeout = (fn, ms, ...args) => {
      if (ms !== 200) return nativeSet(fn, ms, ...args);
      const id = nextId--;
      held.set(id, () => fn(...args));
      return id;
    };
    window.clearTimeout = id => (held.delete(id) ? undefined : nativeClear(id));
    window.heldTimers = () => held.size;
    window.releaseTimers = () => {
      window.setTimeout = nativeSet;
      window.clearTimeout = nativeClear;
      held.forEach(run => run());
      held.clear();
    };
  });
  await benSlider.focus();
  await ben.page.keyboard.press('ArrowRight');
  assert.equal(await benSlider.inputValue(), '3.2');
  assert.equal(await ben.page.evaluate(() => window.heldTimers()), 1, 'the change is pending');
  const latestEpoch = () => Math.max(-1, ...ben.events
    .filter(([event, data]) => event === 'rtfeedback:stateUpdate' && typeof data?.resetEpoch === 'number')
    .map(([, data]) => data.resetEpoch));
  const epochBefore = latestEpoch();
  await feedbackSurface.hover();
  await teacher.getByTitle('Clear all').click();
  await waitUntil(() => latestEpoch() > epochBefore, 'the clear reaches Ben');
  await waitUntil(() => aggregates().at(-1)?.[1].totalResponses === 0, 'the teacher shows the clear');
  // The frame arriving does not mean Ben's page has handled it: wait for the
  // page itself to cancel the pending send before releasing anything
  await ben.page.waitForFunction(() => window.heldTimers() === 0, null, { timeout: 5000 })
    .catch(() => assert.fail('the clear did not cancel the pending slider send'));
  await ben.page.evaluate(() => window.releaseTimers());
  await settlesOn([0, 0, 0, 0, 0, 0, 0, 0, 0], 'a change pending during a clear is dropped');
  step('PASS a slider change pending when the teacher clears is not sent');
  await students[1].page.keyboard.press('ArrowLeft');
  assert.equal(await benSlider.inputValue(), '3');
  await settlesOn([0, 0, 0, 0, 1, 0, 0, 0, 0], 'the earlier value chosen again after a clear is sent');
  step('PASS after a clear, choosing the earlier value again reaches the teacher');
} catch (error) {
  step(`FAIL: ${error.stack || error}`);
  process.exitCode = 1;
} finally {
  await browser?.close();
  await stack?.stop();
  write();
}
