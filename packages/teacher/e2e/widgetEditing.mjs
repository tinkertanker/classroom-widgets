// Regression contracts: Cancel must not persist typed, restored or cleared
// Randomiser lists; Save must persist both lists and exclude removed choices.
// QR encoding failures must be visible and recoverable, including after reload.
// Equal-length encodable input rules out a misleading character-count limit.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createStepLog, newTeacherContext, prepareEvidence, startStack } from './harness.mjs';

const evidence = prepareEvidence('widget-editing', [
  'widget-editing.txt', 'randomiser-cancel.png', 'qr-normal.png',
  'qr-error.png', 'qr-error-narrow.png', 'qr-recovered.png',
  'randomiser-failure.png', 'qr-failure.png',
]);
const { step, write } = createStepLog(join(evidence, 'widget-editing.txt'));
let stack;
let browser;

async function addWidget(page, name) {
  await page.getByTitle('More widgets (⌘K)').click();
  await page.getByRole('textbox', { name: 'Search widgets' }).fill(name);
  await page.getByRole('dialog').getByText(name, { exact: true }).click();
}

async function openRandomiserSettings(page) {
  await page.locator('.react-draggable').hover();
  await page.getByTitle('Settings', { exact: true }).click();
  await page.getByPlaceholder('Start typing a list to randomise...').waitFor();
}

async function checkLists(page, active, removed) {
  assert.equal(await page.getByPlaceholder('Start typing a list to randomise...').inputValue(), active);
  assert.equal(await page.getByPlaceholder('Removed items will appear here...').inputValue(), removed);
}

async function randomiser(page) {
  await addWidget(page, 'Randomiser');
  await openRandomiserSettings(page);
  const active = page.getByPlaceholder('Start typing a list to randomise...');
  const removed = page.getByPlaceholder('Removed items will appear here...');
  await active.fill('Alice\nBob\nChandra');
  await removed.fill('Zoe\nRafi');
  await page.getByRole('button', { name: 'Save', exact: true }).click();

  await openRandomiserSettings(page);
  await active.fill('Dina\nEvan');
  await removed.fill('Dina');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await openRandomiserSettings(page);
  await checkLists(page, 'Alice\nBob\nChandra', 'Zoe\nRafi');
  await page.screenshot({ path: join(evidence, 'randomiser-cancel.png') });
  step('Randomiser: Cancel discards edits to both lists on reopen');

  await page.reload();
  await openRandomiserSettings(page);
  await checkLists(page, 'Alice\nBob\nChandra', 'Zoe\nRafi');
  for (const action of ['Restore all removed items', 'Clear all']) {
    if (action.startsWith('Restore')) await page.getByTitle(action).click();
    else await page.getByRole('button', { name: action, exact: true }).click();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await openRandomiserSettings(page);
    await checkLists(page, 'Alice\nBob\nChandra', 'Zoe\nRafi');
  }
  await page.getByRole('button', { name: 'Suggestions', exact: true }).click();
  await page.getByRole('button', { name: 'Generate fruits', exact: true }).click();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await openRandomiserSettings(page);
  await checkLists(page, 'Alice\nBob\nChandra', 'Zoe\nRafi');
  step('Randomiser: reload, Restore all, Clear all and Suggestions preserve the saved lists after Cancel');

  await active.fill(' Dina \nEvan\nFaye\nDina\n');
  await removed.fill(' Evan \nEvan\n');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const displayed = await page.getByTitle('Double-click to open settings').innerText();
  assert.ok(displayed.includes('Dina') && displayed.includes('Faye'), 'saved active choices appear');
  assert.ok(!displayed.includes('Evan'), 'removed choices are excluded from the reel');
  await page.reload();
  await openRandomiserSettings(page);
  await checkLists(page, 'Dina\nEvan\nFaye', 'Evan');
  step('Randomiser: Save normalises and persists both lists; the reel excludes removed choices');
}

async function waitForPaintedQR(page) {
  await page.waitForFunction(() => {
    const canvas = document.querySelector('canvas');
    if (!canvas) return false;
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] && pixels[i] < 128) return true;
    }
    return false;
  });
}

async function generateQR(page, url) {
  await page.getByPlaceholder('https://example.com').fill(url);
  await page.getByRole('button', { name: 'Generate QR Code', exact: true }).click();
}

async function qr(page) {
  await addWidget(page, 'QR Code');
  await generateQR(page, 'https://example.com/lesson');
  await waitForPaintedQR(page);
  await page.getByPlaceholder('Title', { exact: true }).fill('Lesson');
  await page.getByPlaceholder('Title', { exact: true }).press('Enter');
  await page.screenshot({ path: join(evidence, 'qr-normal.png') });
  step('QR: ordinary URL generates a painted code and editable title');

  await page.getByTitle('Double-click to change URL').dblclick();
  await generateQR(page, `https://example.com/${'a'.repeat(2400)}`);
  const error = page.getByRole('alert');
  await error.waitFor({ timeout: 10000 });
  assert.match(await error.innerText(), /QR code/i);
  assert.match(await error.innerText(), /shorter/i);
  await page.getByRole('button', { name: 'Change URL', exact: true }).waitFor();
  await page.screenshot({ path: join(evidence, 'qr-error.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await error.waitFor();
  await page.screenshot({ path: join(evidence, 'qr-error-narrow.png') });
  step('QR: oversized URL has an actionable error, including a narrow-screen reload');

  await page.getByRole('button', { name: 'Change URL', exact: true }).click();
  await generateQR(page, 'https://example.com/recovered');
  await waitForPaintedQR(page);
  assert.equal(await error.count(), 0, 'successful retry clears the encoding error');
  await page.getByPlaceholder('Title', { exact: true }).fill('Recovered');
  await page.getByPlaceholder('Title', { exact: true }).press('Enter');
  await page.screenshot({ path: join(evidence, 'qr-recovered.png') });
  step('QR: Change URL recovers to a painted code without a stale error');

  await page.setViewportSize({ width: 1400, height: 900 });
  await page.getByTitle('Double-click to change URL').dblclick();
  // QR alphanumeric mode fits this path, unlike the same-length lowercase path.
  await generateQR(page, `https://example.com/${'A'.repeat(2400)}`);
  await waitForPaintedQR(page);
  assert.equal(await error.count(), 0, 'equal-length encodable URL is not rejected');
  step('QR: equal-length 2,420-character uppercase-path URL still encodes successfully');
}

try {
  stack = await startStack();
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  for (const [name, run] of [['randomiser', randomiser], ['qr', qr]]) {
    const context = await newTeacherContext(browser, { deviceScaleFactor: 2 });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
      await page.goto(stack.teacherUrl);
      await run(page);
      assert.deepEqual(errors, [], 'no uncaught JavaScript errors');
      step(`PASS: ${name}`);
    } catch (error) {
      await page.screenshot({ path: join(evidence, `${name}-failure.png`) });
      step(`FAIL: ${name}: ${error.stack || error}`);
      process.exitCode = 1;
    } finally {
      await context.close();
    }
  }
} catch (error) {
  step(`FAIL: ${error.stack || error}`);
  process.exitCode = 1;
} finally {
  await browser?.close();
  await stack?.stop();
  write();
}
