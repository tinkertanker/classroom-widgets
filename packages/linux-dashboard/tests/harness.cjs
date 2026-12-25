// Shared setup for the real-Electron scripts in this folder. Not a test itself.
const electron = require('electron');
const { app } = electron;
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');

const root = resolve(__dirname, '..');
const lines = [];
const record = message => { lines.push(message); console.log(message); };
const delay = ms => new Promise(done => setTimeout(done, ms));
let evidence;
let temporary;

/**
 * Points Electron and the settings file at a fresh temporary profile. Call it
 * before requiring anything from ../out/main.
 */
function setupProfile(evidenceName, profilePrefix) {
  evidence = resolve(process.env.CLASSROOM_WIDGETS_TEST_EVIDENCE_DIR
    || join(tmpdir(), 'classroom-widgets-test-evidence', evidenceName));
  mkdirSync(evidence, { recursive: true });
  temporary = mkdtempSync(join(tmpdir(), profilePrefix));
  app.setAppPath(root);
  app.setPath('userData', temporary);
  app.setPath('sessionData', temporary);
  process.env.XDG_CONFIG_HOME = temporary;
  return { evidence, temporary };
}

/** Polls `check` every 50 ms, `attempts` times, and returns its first truthy value. */
async function until(label, check, attempts = 200) {
  for (let i = 0; i < attempts; i++) {
    const value = await check();
    if (value) return value;
    await delay(50);
  }
  throw new Error(`Timed out: ${label}`);
}

/** Records a failure, writes the log to `file` in the evidence folder, removes the profile and exits. */
function endRun(error, file) {
  if (error) record(`FAIL: ${error.stack || error}`);
  writeFileSync(join(evidence, file), lines.join('\n') + '\n');
  rmSync(temporary, { recursive: true, force: true });
  app.exit(error ? 1 : 0);
}

/**
 * Reports one 2560x800 X screen to the app as two side-by-side 1280x800
 * displays. Call it before requiring ../out/main/main.js so this ready
 * handler runs before the app's own.
 */
function reportTwoDisplays() {
  const LEFT = { x: 0, y: 0, width: 1280, height: 800 };
  const RIGHT = { x: 1280, y: 0, width: 1280, height: 800 };
  const displays = [LEFT, RIGHT].map((bounds, index) => ({
    id: index + 1, bounds, workArea: bounds, size: { width: bounds.width, height: bounds.height },
    workAreaSize: { width: bounds.width, height: bounds.height }, scaleFactor: 1, rotation: 0, internal: false,
  }));
  const overlap = (a, b) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))
    * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  // The screen module is only usable once the app is ready.
  app.whenReady().then(() => {
    const { screen } = electron;
    screen.getAllDisplays = () => displays;
    screen.getPrimaryDisplay = () => displays[0];
    screen.getDisplayMatching = (rect) => (overlap(rect, RIGHT) > overlap(rect, LEFT) ? displays[1] : displays[0]);
  });
  return { LEFT, RIGHT };
}

module.exports = { lines, record, delay, setupProfile, until, endRun, reportTwoDisplays };
