// End-to-end check for the Drop Box "Copy all" and "Download CSV" buttons.
//
// Starts the real server, teacher app and student app on free ports, starts a
// Drop Box in the teacher app, joins it from four student pages that submit
// through the student UI, then copies and downloads the submissions and checks
// what the teacher gets. Then it clears the box, has one more student submit,
// and reloads the teacher page to check only that submission comes back. From
// the repository root:
//
//   pnpm --filter @classroom-widgets/teacher e2e:dropbox
//
// It needs a Chromium build that matches playwright-core. Install one with
// `pnpm --filter @classroom-widgets/teacher exec playwright-core install chromium`,
// or point PLAYWRIGHT_BROWSERS_PATH at an existing install.
//
// Evidence goes to $CLASSROOM_WIDGETS_TEST_EVIDENCE_DIR (default: the system
// temp directory's classroom-widgets-test-evidence/dropbox-export):
// dropbox-export.txt (every step and what it observed), clipboard.txt,
// download.csv (the downloaded file, byte for byte), and screenshots
// 1-empty.png, 2-submissions.png, 3-copied.png and 4-cleared-after-reload.png
// (failure.png if a step fails).
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createStepLog, joinAsStudent, newTeacherContext, prepareEvidence, startStack } from './harness.mjs';

const evidence = prepareEvidence('dropbox-export', ['dropbox-export.txt', 'clipboard.txt', 'download.csv',
  '1-empty.png', '2-submissions.png', '3-copied.png', '4-cleared-after-reload.png', 'failure.png']);

const STUDENTS = [
  { name: 'Ada Lim', content: 'example.com/ada-project', expected: 'https://example.com/ada-project', type: 'Link' },
  { name: 'Ben "BT" Tan', content: 'Our group, the Otters, picked option B', type: 'Text' },
  { name: '陈小明', content: 'Line one\nline two', type: 'Text' },
  { name: 'Dee', content: '=1+1', type: 'Text' },
];

const { step, write: writeLog } = createStepLog(join(evidence, 'dropbox-export.txt'));

// Parses RFC 4180 CSV (quoted fields may hold commas, quotes and line breaks).
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') { row.push(field); field = ''; }
    else if (char === '\r' && text[i + 1] === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; }
    else field += char;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

const localDate = (date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()]
  .map((part, index) => (index ? String(part).padStart(2, '0') : String(part))).join('-');

let stack;
let browser;
let teacherPage;
let failed = false;

try {
  step(`# Drop Box export E2E, ${new Date().toISOString()}`);
  stack = await startStack();
  const { teacherUrl, serverUrl, studentUrl } = stack;
  step(`teacher ${teacherUrl}, server ${serverUrl}, student ${studentUrl}`);
  step('PASS server, teacher app and student app started');

  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  const teacherContext = await newTeacherContext(browser, { acceptDownloads: true });
  await teacherContext.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: teacherUrl });
  teacherPage = await teacherContext.newPage();
  teacherPage.on('pageerror', (error) => step(`teacher page error: ${error.message}`));

  await teacherPage.goto(teacherUrl);
  await teacherPage.getByTitle('More widgets (⌘K)').click();
  await teacherPage.getByText('Drop Box', { exact: true }).first().click();
  await teacherPage.getByRole('button', { name: /Start Drop Box/ }).click();
  const copyButton = teacherPage.getByRole('button', { name: 'Copy all submissions' });
  const downloadButton = teacherPage.getByRole('button', { name: 'Download submissions as CSV' });
  await copyButton.waitFor();
  const code = (await teacherPage.locator('code').filter({ hasText: /^[A-Z0-9]{6}$/ }).first().textContent()).trim();
  step(`PASS teacher started a Drop Box in session ${code}`);

  assert.equal(await copyButton.isDisabled(), true, 'Copy all is disabled with no submissions');
  assert.equal(await downloadButton.isDisabled(), true, 'Download CSV is disabled with no submissions');
  await teacherPage.screenshot({ path: join(evidence, '1-empty.png') });
  step('PASS Copy all and Download CSV are disabled with no submissions (1-empty.png)');

  for (const student of STUDENTS) {
    const studentPage = await joinAsStudent(browser, studentUrl, code, student.name);
    await studentPage.getByRole('textbox', { name: 'Share a Link or Text' }).fill(student.content);
    await studentPage.getByRole('button', { name: 'Submit' }).click();
    await studentPage.getByText('Submitted successfully!').waitFor();
    await studentPage.close();
    step(`PASS student ${JSON.stringify(student.name)} submitted ${JSON.stringify(student.content)} from the student app`);
  }

  await teacherPage.getByText(`${STUDENTS.length} submissions`).waitFor();
  assert.equal(await copyButton.isDisabled(), false, 'Copy all is enabled once submissions arrive');
  assert.equal(await downloadButton.isDisabled(), false, 'Download CSV is enabled once submissions arrive');
  await teacherPage.mouse.move(700, 450);
  await teacherPage.screenshot({ path: join(evidence, '2-submissions.png') });
  step(`PASS teacher sees ${STUDENTS.length} submissions and both buttons are enabled (2-submissions.png)`);

  await copyButton.click();
  await teacherPage.getByRole('status').filter({ hasText: 'Copied all submissions' }).waitFor({ state: 'attached' });
  const clipboard = await teacherPage.evaluate(() => navigator.clipboard.readText());
  writeFileSync(join(evidence, 'clipboard.txt'), clipboard);
  const expectedClipboard = STUDENTS
    .map((student) => `${student.name}: ${(student.expected ?? student.content).replace(/\n/g, ' ')}`)
    .join('\n');
  assert.equal(clipboard, expectedClipboard, 'clipboard holds one "Name: content" line per submission');
  assert.equal(await copyButton.getAttribute('aria-label'), 'Copy all submissions', 'the button label stays fixed');
  await teacherPage.screenshot({ path: join(evidence, '3-copied.png') });
  step('PASS Copy all put one line per submission on the clipboard and announced "Copied all submissions" (clipboard.txt, 3-copied.png)');

  const [download] = await Promise.all([teacherPage.waitForEvent('download'), downloadButton.click()]);
  const downloadPath = join(evidence, 'download.csv');
  await download.saveAs(downloadPath);
  assert.equal(download.suggestedFilename(), `drop-box-${localDate(new Date())}.csv`, 'filename carries today\'s local date');
  const bytes = readFileSync(downloadPath);
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'file starts with a UTF-8 BOM');
  const rows = parseCsv(bytes.subarray(3).toString('utf8'));
  assert.deepEqual(rows[0], ['Name', 'Content', 'Type', 'Submitted at']);
  assert.equal(rows.length, STUDENTS.length + 1, 'one row per submission');
  STUDENTS.forEach((student, index) => {
    const [name, content, type, submittedAt] = rows[index + 1];
    const expectedContent = student.expected ?? student.content;
    assert.equal(name, student.name);
    assert.equal(content, expectedContent.startsWith('=') ? `'${expectedContent}` : expectedContent);
    assert.equal(type, student.type);
    assert.match(submittedAt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  });
  step(`PASS Download CSV saved ${download.suggestedFilename()} with a BOM, a header and ${STUDENTS.length} rows that parse back to the submitted values, "=1+1" exported as "'=1+1" (download.csv)`);

  // A reload restores the Drop Box from the server, so cleared submissions
  // must be gone there too. Only the one made after the clear may come back.
  const dropBox = teacherPage.locator('.widget-surface', { hasText: 'Drop Box ·' });
  const countIs = (count) => teacherPage.getByText(`Drop Box · ${count}`).waitFor();
  await dropBox.hover();
  teacherPage.once('dialog', (dialog) => dialog.accept());
  await teacherPage.getByTitle('Clear all').click();
  await countIs('0 submissions');
  const lateStudent = await joinAsStudent(browser, studentUrl, code, 'Eve');
  await lateStudent.getByRole('textbox', { name: 'Share a Link or Text' }).fill('After the clear');
  await lateStudent.getByRole('button', { name: 'Submit' }).click();
  await lateStudent.getByText('Submitted successfully!').waitFor();
  await countIs('1 submission');
  await teacherPage.reload();
  await teacherPage.getByText('After the clear', { exact: true }).waitFor();
  const stats = await teacherPage.getByText(/^Drop Box · \d+ submissions?$/).textContent();
  assert.equal(stats, 'Drop Box · 1 submission', 'cleared submissions came back after a reload');
  await teacherPage.screenshot({ path: join(evidence, '4-cleared-after-reload.png') });
  step('PASS Clear all clears the server: after a reload only the submission made after the clear is back (4-cleared-after-reload.png)');
  step('RESULT: PASS');
} catch (error) {
  failed = true;
  step(`FAIL ${error.message}`);
  step('RESULT: FAIL');
  if (teacherPage) await teacherPage.screenshot({ path: join(evidence, 'failure.png') }).catch(() => {});
} finally {
  writeLog();
  console.log(`Evidence: ${evidence}`);
  await browser?.close().catch(() => {});
  await stack?.stop();
}

process.exit(failed ? 1 : 0);
