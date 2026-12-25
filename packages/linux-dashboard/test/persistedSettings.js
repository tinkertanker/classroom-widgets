const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

/** Loads out/main/settings.js against a temporary settings.json holding `initial`. */
function persistedSettings(t, initial) {
  const directory = mkdtempSync(join(tmpdir(), 'dashboard-settings-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, 'settings.json');
  writeFileSync(path, JSON.stringify(initial));
  const exports = {};
  runInNewContext(readFileSync(join(__dirname, '../out/main/settings.js'), 'utf8'), {
    exports,
    process: { ...process, env: { ...process.env, XDG_CONFIG_HOME: directory } },
    require(name) {
      if (name === 'electron') return { app: { getPath: () => directory } };
      if (name === './log') return { log: { warn() {} } };
      if (name.startsWith('./')) return require('../out/main/' + name.slice(2));
      return require(name);
    },
  });
  return { load: () => exports.DashboardSettings.load(), raw: () => JSON.parse(readFileSync(path, 'utf8')) };
}

module.exports = { persistedSettings };
