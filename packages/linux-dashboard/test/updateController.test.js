const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { mkdtemp, mkdir, readdir, readFile, writeFile, chmod, rm, symlink, lutimes, utimes } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { appImageUpdateScript, UpdateController } = require('../out/main/updateController.js');

const execFileAsync = promisify(execFile);

const releasePage = 'https://example.test/releases/v2.0.0';

function releaseResponse(kind = 'deb') {
  const suffix = kind === 'appimage' ? '-linux-x86_64.AppImage' : '-linux-amd64.deb';
  return {
    ok: true,
    status: 200,
    async json() {
      return {
        tag_name: 'v2.0.0',
        html_url: releasePage,
        assets: [{
          name: `ClassroomWidgets-v2.0.0${suffix}`,
          browser_download_url: 'https://example.test/update-package',
          digest: `sha256:${'a'.repeat(64)}`,
        }],
      };
    },
  };
}

function harness({ responses = [], fetch, download, installAppImage, installDeb, useDefaultInstallDeb = false, useDefaultDownload = false, execFile, openPath, openExternal } = {}) {
  const dialogs = [];
  const downloads = [];
  const appImageInstalls = [];
  const debInstalls = [];
  const opened = [];
  const execFiles = [];
  const openedPaths = [];
  let relaunches = 0;
  let quits = 0;
  const queue = [...responses];
  const dependencies = {
    isPackaged: () => true,
    fetch: fetch || (async () => releaseResponse(process.env.APPIMAGE ? 'appimage' : 'deb')),
    async showMessageBox(options) {
      dialogs.push(options);
      return { response: queue.shift() ?? 1 };
    },
    async openExternal(url) {
      opened.push(url);
      if (openExternal) return openExternal(url);
    },
    async openPath(path) {
      openedPaths.push(path);
      return openPath ? openPath(path) : '';
    },
    async execFile(file, args) {
      execFiles.push([file, args]);
      if (execFile) return execFile(file, args);
    },
    relaunch() { relaunches += 1; },
    async download(asset) {
      downloads.push(asset);
      if (download) return download(asset);
      return '/tmp/intercepted-update-package';
    },
    async installAppImage(path) {
      appImageInstalls.push(path);
      if (installAppImage) return installAppImage(path);
    },
  };
  if (useDefaultDownload) delete dependencies.download;
  if (!useDefaultInstallDeb) {
    dependencies.installDeb = async (path, pageUrl) => {
      debInstalls.push([path, pageUrl]);
      if (installDeb) return installDeb(path, pageUrl);
    };
  }
  const controller = new UpdateController('1.0.0', () => {
    if (!useDefaultInstallDeb) assert.fail('must not quit in controller tests');
    quits += 1;
  }, dependencies);
  return {
    controller, dialogs, downloads, appImageInstalls, debInstalls, opened, execFiles, openedPaths,
    get relaunches() { return relaunches; },
    get quits() { return quits; },
  };
}

test('automatic check publishes an available version without interrupting', async () => {
  delete process.env.APPIMAGE;
  const h = harness();
  const versions = [];
  h.controller.on('updateAvailable', (version) => versions.push(version));

  await h.controller.check();

  assert.deepEqual(versions, ['2.0.0']);
  assert.deepEqual(h.dialogs, []);
  assert.deepEqual(h.downloads, []);
});

test('successful checks clear a withdrawn or installed update', async () => {
  delete process.env.APPIMAGE;
  let check = 0;
  const h = harness({
    fetch: async () => {
      check += 1;
      const release = await releaseResponse().json();
      if (check === 2) release.assets = [];
      if (check === 3) release.tag_name = 'v1.0.0';
      return { ok: true, status: 200, async json() { return release; } };
    },
  });
  const versions = [];
  h.controller.on('updateAvailable', (version) => versions.push(version));

  await h.controller.check();
  await h.controller.check();
  await h.controller.check();

  assert.deepEqual(versions, ['2.0.0', null, null]);
  assert.deepEqual(h.dialogs, []);
});

test('manual approved download failure is visible and offers Downloads', async () => {
  delete process.env.APPIMAGE;
  const h = harness({
    responses: [0, 0],
    download: async () => { throw new Error('Update download returned 503'); },
  });

  await h.controller.check(true);

  assert.equal(h.dialogs.length, 2);
  assert.equal(h.dialogs[1].message, 'Unable to install update.');
  assert.match(h.dialogs[1].detail, /Update download returned 503/);
  assert.deepEqual(h.dialogs[1].buttons, ['Open Downloads', 'Cancel']);
  assert.deepEqual(h.opened, [releasePage]);
  assert.deepEqual(h.debInstalls, []);
});

test('manual Downloads launch failure preserves installation feedback and permits another check', async () => {
  delete process.env.APPIMAGE;
  const h = harness({
    responses: [0, 0, 1],
    download: async () => { throw new Error('Update download returned 503'); },
    openExternal: async () => { throw new Error('No default browser is configured'); },
  });

  await h.controller.check(true);

  assert.deepEqual(h.dialogs.map((dialog) => dialog.message), [
    'Classroom Widgets 2.0.0 is available.',
    'Unable to install update.',
  ]);
  assert.match(h.dialogs[1].detail, /Update download returned 503/);
  assert.deepEqual(h.opened, [releasePage]);

  await h.controller.check(true);

  assert.equal(h.dialogs.length, 3);
  assert.equal(h.dialogs[2].message, 'Classroom Widgets 2.0.0 is available.');
  assert.equal(h.downloads.length, 1, 'Later on the second check must not retry the download');
});

test('manual Downloads launch failure for a missing package is not an update-check failure', async () => {
  delete process.env.APPIMAGE;
  const h = harness({
    responses: [0],
    fetch: async () => {
      const release = await releaseResponse().json();
      return { ok: true, async json() { return { ...release, assets: [] }; } };
    },
    openExternal: async () => { throw new Error('Desktop browser portal unavailable'); },
  });

  await h.controller.check(true);

  assert.equal(h.dialogs.length, 1);
  assert.equal(h.dialogs[0].message, 'Update available');
  assert.match(h.dialogs[0].detail, /Linux package is not attached yet/);
  assert.deepEqual(h.opened, [releasePage]);
  assert.deepEqual(h.downloads, []);
});

test('manual check failure explains how to retry and checking resets', async () => {
  delete process.env.APPIMAGE;
  let attempts = 0;
  const h = harness({
    fetch: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('network unavailable');
      return releaseResponse();
    },
    responses: [1, 1],
  });

  await h.controller.check(true);
  await h.controller.check(true);

  assert.equal(attempts, 2);
  assert.equal(h.dialogs[0].message, 'Unable to check for updates.');
  assert.match(h.dialogs[0].detail, /connection.*try again/i);
  assert.match(h.dialogs[1].message, /2\.0\.0 is available/);
});

test('automatic check failure before approval stays quiet', async () => {
  delete process.env.APPIMAGE;
  const h = harness({ fetch: async () => { throw new Error('offline'); } });

  await h.controller.check();

  assert.deepEqual(h.dialogs, []);
  assert.deepEqual(h.downloads, []);
});

test('approved AppImage staging error identifies the unwritable location and recovery path', async () => {
  const previous = process.env.APPIMAGE;
  process.env.APPIMAGE = '/opt/Classroom Widgets/ClassroomWidgets.AppImage';
  try {
    const h = harness({
      responses: [0, 1],
      installAppImage: async () => {
        throw new Error("EACCES: permission denied, copyfile '/tmp/update' -> '/opt/Classroom Widgets/ClassroomWidgets.AppImage.update-123'");
      },
    });

    await h.controller.check(true);

    assert.deepEqual(h.appImageInstalls, ['/tmp/intercepted-update-package']);
    assert.equal(h.dialogs[1].message, 'Unable to install update.');
    assert.match(h.dialogs[1].detail, /permission denied/);
    assert.match(h.dialogs[1].detail, /\/opt\/Classroom Widgets\/ClassroomWidgets\.AppImage/);
    assert.match(h.dialogs[1].detail, /writable/i);
    assert.deepEqual(h.dialogs[1].buttons, ['Open Downloads', 'Cancel']);
  } finally {
    if (previous === undefined) delete process.env.APPIMAGE;
    else process.env.APPIMAGE = previous;
  }
});

// Points os.tmpdir() at an empty folder, so the test sees every update folder the controller leaves.
async function withTemporaryTmpdir(t) {
  const previous = process.env.TMPDIR;
  const directory = await mkdtemp(join(tmpdir(), 'cw-update-tmp-'));
  process.env.TMPDIR = directory;
  t.after(async () => {
    if (previous === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = previous;
    await rm(directory, { recursive: true, force: true });
  });
  return directory;
}

const updateFolders = async (directory) => (await readdir(directory)).filter((name) => name.startsWith('classroom-widgets-update-')).sort();

test('a failed download removes its temporary folder', async (t) => {
  delete process.env.APPIMAGE;
  const directory = await withTemporaryTmpdir(t);
  const h = harness({
    responses: [0, 1],
    useDefaultDownload: true,
    fetch: async (url) => (url === 'https://example.test/update-package' ? new Response('not the package') : releaseResponse()),
  });

  await h.controller.check(true);

  assert.equal(h.dialogs[1].message, 'Unable to install update.');
  assert.match(h.dialogs[1].detail, /checksum verification failed/);
  assert.deepEqual(await updateFolders(directory), []);
});

test('a new download removes only its own update folders older than a day', async (t) => {
  delete process.env.APPIMAGE;
  const directory = await withTemporaryTmpdir(t);
  const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
  const outside = await mkdtemp(join(tmpdir(), 'cw-outside-'));
  t.after(() => rm(outside, { recursive: true, force: true }));
  await writeFile(join(outside, 'keep.txt'), 'not an update');
  const stale = async (name, kind = 'folder') => {
    const path = join(directory, name);
    if (kind === 'folder') {
      await mkdir(path);
      await writeFile(join(path, 'ClassroomWidgets-v1.9.0-linux-amd64.deb'), 'old package');
    } else if (kind === 'file') {
      await writeFile(path, 'same-prefix file');
    } else {
      await symlink(outside, path);
    }
    await (kind === 'link' ? lutimes : utimes)(path, twoDaysAgo, twoDaysAgo);
  };
  await stale('classroom-widgets-update-Ab12Cd');
  await mkdir(join(directory, 'classroom-widgets-update-Rc3nt9'));
  await stale('classroom-widgets-update-notmkdtemp');
  await stale('classroom-widgets-update-F1le00', 'file');
  await stale('classroom-widgets-update-L1nk00', 'link');
  await stale('other-app-update-Ab12Cd');
  const h = harness({
    responses: [0, 1],
    useDefaultDownload: true,
    fetch: async (url) => (url === 'https://example.test/update-package' ? new Response('not the package') : releaseResponse()),
  });

  await h.controller.check(true);

  assert.deepEqual(await updateFolders(directory), [
    'classroom-widgets-update-F1le00',
    'classroom-widgets-update-L1nk00',
    'classroom-widgets-update-Rc3nt9',
    'classroom-widgets-update-notmkdtemp',
  ]);
  assert.ok((await readdir(directory)).includes('other-app-update-Ab12Cd'));
  assert.equal(await readFile(join(outside, 'keep.txt'), 'utf8'), 'not an update');
});

test('a verified download stays in place for the installer', async (t) => {
  delete process.env.APPIMAGE;
  const directory = await withTemporaryTmpdir(t);
  const body = 'the real package';
  const digest = `sha256:${createHash('sha256').update(body).digest('hex')}`;
  const h = harness({
    responses: [0],
    useDefaultDownload: true,
    fetch: async (url) => {
      if (url === 'https://example.test/update-package') return new Response(body);
      const release = await releaseResponse().json();
      release.assets[0].digest = digest;
      return { ok: true, status: 200, async json() { return release; } };
    },
  });

  await h.controller.check(true);

  assert.equal(h.debInstalls.length, 1);
  const [packagePath] = h.debInstalls[0];
  assert.ok(packagePath.startsWith(directory));
  assert.equal(await readFile(packagePath, 'utf8'), body);
});

// Runs the real AppImage swap script under /bin/sh against stub executables that
// log their arguments, so the test fails if either the replacement launch or
// the rollback launch stops forwarding the effective Ozone backend.
async function runAppImageUpdateScript({ replacementSurvives, ozone, expectedLaunches }) {
  const dir = await mkdtemp(join(tmpdir(), 'cw-appimage-update-'));
  try {
    const log = join(dir, 'launches.log');
    const stub = (label, body = '') => `#!/bin/sh\necho "${label}:$*" >> "${log}"\n${body}`;
    const current = join(dir, 'ClassroomWidgets.AppImage');
    const staged = join(dir, 'staged.AppImage');
    const backup = join(dir, 'backup.AppImage');
    const script = join(dir, 'update.sh');
    await writeFile(current, stub('current'));
    await writeFile(staged, stub('replacement', replacementSurvives ? 'sleep 3' : 'exit 0'));
    await writeFile(script, appImageUpdateScript());
    await Promise.all([current, staged, script].map((file) => chmod(file, 0o755)));
    // The maximum PID is never live, so the wait loop sees the parent as exited at once.
    // The script's launch arguments are: parent pid, staged, current, backup, script, ozone.
    await execFileAsync('/bin/sh', [script, '2147483647', staged, current, backup, script, ozone]);
    // The launches are backgrounded, so the shell can exit before the last stub has logged.
    for (let attempt = 0; attempt < 50; attempt++) {
      const lines = (await readFile(log, 'utf8').catch(() => '')).trim().split('\n').filter(Boolean);
      if (lines.length >= expectedLaunches) return lines;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`expected ${expectedLaunches} launches, log has: ${await readFile(log, 'utf8').catch(() => '')}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('AppImage update script forwards the Ozone backend to the replacement and rollback launches', async () => {
  const ozone = '--ozone-platform=wayland';
  const [replaced, rolledBack] = await Promise.all([
    runAppImageUpdateScript({ replacementSurvives: true, ozone, expectedLaunches: 1 }),
    runAppImageUpdateScript({ replacementSurvives: false, ozone, expectedLaunches: 2 }),
  ]);
  assert.deepEqual(replaced, [`replacement:${ozone}`]);
  assert.deepEqual(rolledBack, [`replacement:${ozone}`, `current:${ozone}`]);
});

test('AppImage update script launches without an Ozone argument when none is in effect', async () => {
  assert.deepEqual(await runAppImageUpdateScript({ replacementSurvives: true, ozone: '', expectedLaunches: 1 }), ['replacement:']);
});

test('manual approved deb failure reports package-manager and opener errors', async () => {
  delete process.env.APPIMAGE;
  const h = harness({
    responses: [0, 1],
    useDefaultInstallDeb: true,
    execFile: async () => { throw new Error('pkexec: authorization failed'); },
    openPath: async () => 'No application is registered for .deb files',
  });

  await h.controller.check(true);

  assert.deepEqual(h.execFiles, [['pkexec', ['apt-get', 'install', '-y', '/tmp/intercepted-update-package']]]);
  assert.deepEqual(h.openedPaths, ['/tmp/intercepted-update-package']);
  assert.equal(h.dialogs[1].message, 'Unable to install update.');
  assert.match(h.dialogs[1].detail, /pkexec: authorization failed/);
  assert.match(h.dialogs[1].detail, /No application is registered for \.deb files/);
  assert.deepEqual(h.dialogs[1].buttons, ['Open Downloads', 'Cancel']);
  assert.equal(h.relaunches, 0);
  assert.equal(h.quits, 0);
});

test('manual approved deb failure preserves a rejected opener error and offers Downloads', async () => {
  delete process.env.APPIMAGE;
  const h = harness({
    responses: [0, 0],
    useDefaultInstallDeb: true,
    execFile: async () => { throw new Error('pkexec exited with status 126'); },
    openPath: async () => { throw new Error('desktop package portal unavailable'); },
  });

  await h.controller.check(true);

  assert.equal(h.dialogs[1].message, 'Unable to install update.');
  assert.match(h.dialogs[1].detail, /pkexec exited with status 126/);
  assert.match(h.dialogs[1].detail, /desktop package portal unavailable/);
  assert.deepEqual(h.opened, [releasePage]);
  assert.equal(h.relaunches, 0);
  assert.equal(h.quits, 0);
});

test('successful native deb install relaunches and quits without opening the package', async () => {
  delete process.env.APPIMAGE;
  const h = harness({
    responses: [0],
    useDefaultInstallDeb: true,
    openPath: async () => assert.fail('must not open the package after a successful native install'),
  });

  await h.controller.check(true);

  assert.equal(h.dialogs.length, 1);
  assert.deepEqual(h.openedPaths, []);
  assert.equal(h.relaunches, 1);
  assert.equal(h.quits, 1);
});

test('successful desktop package handoff is not reported as an installation failure', async () => {
  delete process.env.APPIMAGE;
  const h = harness({
    responses: [0],
    useDefaultInstallDeb: true,
    execFile: async () => { throw new Error('no graphical PolicyKit agent'); },
    openPath: async () => '',
  });

  await h.controller.check(true);

  assert.equal(h.dialogs.length, 1);
  assert.deepEqual(h.openedPaths, ['/tmp/intercepted-update-package']);
  assert.equal(h.relaunches, 0);
  assert.equal(h.quits, 0);
});
