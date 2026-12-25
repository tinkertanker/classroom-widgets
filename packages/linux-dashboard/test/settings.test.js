const test = require('node:test');
const assert = require('node:assert/strict');
const { persistedSettings } = require('./persistedSettings');

test('Display Show and Dismiss explicit null assignments survive save and reload', t => {
  const h = persistedSettings(t, { displayPreviewShortcut: 'Ctrl+Alt+S', displayPreviewDismissShortcut: 'Ctrl+Alt+D' });
  const settings = h.load();
  assert.equal(settings.displayPreviewDismissShortcut, 'Ctrl+Alt+D');
  // WidgetShortcutController.setDisplayShortcut assigns the field, then notifies.
  settings.displayPreviewShortcut = null;
  settings.displayPreviewDismissShortcut = null;
  settings.notifyChanged();
  assert.equal(h.raw().displayPreviewShortcut, null);
  assert.equal(h.raw().displayPreviewDismissShortcut, null);
  const reloaded = h.load();
  assert.equal(reloaded.displayPreviewShortcut, null);
  assert.equal(reloaded.displayPreviewDismissShortcut, null);
});

test('legacy Display Show is retained and missing Dismiss stays distinguishable from null', t => {
  const h = persistedSettings(t, { displayPreviewShortcut: 'Ctrl+Alt+S' });
  const settings = h.load();
  settings.save();
  assert.equal(h.raw().displayPreviewShortcut, 'Ctrl+Alt+S');
  assert.equal(Object.hasOwn(h.raw(), 'displayPreviewDismissShortcut'), false);
  settings.displayPreviewDismissShortcut = null;
  settings.notifyChanged();
  assert.equal(h.load().displayPreviewDismissShortcut, null);
});

test('output volume defaults to full and persisted values are clamped', t => {
  const legacy = persistedSettings(t, { backgroundOpacity: 0.5 });
  assert.equal(legacy.load().outputVolume, 1);

  const tooLoud = persistedSettings(t, { outputVolume: 4 });
  assert.equal(tooLoud.load().outputVolume, 1);

  const muted = persistedSettings(t, { outputVolume: -1 });
  assert.equal(muted.load().outputVolume, 0);
});

test('Display reconnect showing defaults on for older settings and an opt-out survives reload', t => {
  const legacy = persistedSettings(t, { backgroundOpacity: 0.5 });
  assert.equal(legacy.load().displayPreviewShowOnReconnect, true);

  const optedOut = persistedSettings(t, { displayPreviewShowOnReconnect: false });
  const settings = optedOut.load();
  assert.equal(settings.displayPreviewShowOnReconnect, false);
  settings.save();
  assert.equal(optedOut.raw().displayPreviewShowOnReconnect, false);
});
