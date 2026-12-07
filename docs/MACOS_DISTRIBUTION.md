# macOS app and distribution

Classroom Widgets for macOS is a signed and notarized desktop and menu-bar app for opening compact classroom widgets that stay above other apps. It requires macOS 13 or later on Apple silicon or Intel. The native Swift host embeds a production build of the teacher interface for its widget content.

## Install

1. Open the [GitHub releases page](https://github.com/tinkertanker/classroom-widgets/releases), where the latest release appears first.
2. Download `ClassroomWidgets-v<version>-macos.dmg` and open it.
3. Drag Classroom Widgets to Applications.
4. Launch Classroom Widgets from Applications. Its widget launcher appears in the Dock, and quick actions remain available from the menu bar.

Public DMGs are Developer ID signed, notarized by Apple, and stapled. Each release page includes the DMG SHA-256 checksum.

## Use the app

Launch Classroom Widgets from Applications or select **Open Widget Launcher** from its menu-bar menu to browse and search the available widgets. For faster access, pick a widget at the top of the menu. The menu lists them most used first, each with its keyboard shortcut, in groups separated by lines:

- Display, Timer, Text Banner
- Traffic Light, Task Cue
- Randomiser, List
- Link Shortener, QR Code, Sound Effects, Background Music

On a fresh install the widget shortcuts are Control-Option-Command-1 to 9 in that order, and Display is Control-Option-Command-0. Background Music, tenth in the list, starts without a shortcut; assign one in Settings. Installs still using the original default shortcuts move to this numbering once; any customised shortcuts are kept.

Each widget opens in its own floating window. Adding a widget closes the launcher, whether it was picked in the launcher, from the menu, with its shortcut or with a widget's **+** button. Closing the launcher does not close the widgets or quit the app; use Command-Q or **Quit** to exit. Clicking the Dock icon reopens the launcher. Launch at login starts the app without presenting the launcher. The menu also provides **Arrange Widgets**, **Settings**, **Launch at Login**, **Check for Updates**, **About**, and **Quit**. Hold Option while the menu is open to replace **Open Widget Launcher** with **Reload Widgets**.

Settings include:

- Launch at login
- Show floating widgets on all Spaces
- Floating-widget background opacity
- Link shortening provider: TinyURL (default, no sign-up), spoo.me, or Short.io
- A configurable global shortcut for opening Settings (default: Command-Option-Comma)
- Configurable global shortcuts for launching each widget (the first nine default to Command-Option-Control-1 through 9)

Display has separate **Show** and **Dismiss** shortcuts, both defaulting to
**Command-Option-Control-0**. Matching shortcuts toggle the preview; different
shortcuts act independently. Existing Display Show assignments are retained and
initially copied to Dismiss. Clearing either assignment keeps it unassigned.
Menu and launcher actions always show Display. **Move to Previous/Next
Display** shortcuts (defaults: Command-Option-Control-Left and
Command-Option-Control-Right) move the focused widget panel between monitors;
both are configurable in Settings like the others. Reopening keeps the
existing macOS source-selection and screen-recording permission behavior.

The **Link Shortener** settings tab stores the provider and optional Short.io public
key/domain in this Mac's preferences. All floating Link Shortener and QR Code
widgets share these settings, including newly opened widgets. Widget settings
buttons open the native Settings window. Use a public `pk_...` key, never a secret
API key. Creating a short link sends its destination URL to the selected provider.

## Automatic updates

The installed app checks the latest stable GitHub release shortly after launch.
Select **Check for Updates…** from the menu-bar menu to check on demand. The app
asks before downloading, verifies the release asset's published SHA-256 digest,
bundle identifier, version, and code signature, then replaces and restarts itself.
The app must be run from a writable location such as `/Applications`; a copy still
running from a mounted DMG cannot replace itself.

The DMG remains the first-install artifact. Each release also includes
`ClassroomWidgets-v<version>-mac.zip` and `ClassroomWidgets-v<version>-macos.zip`,
which contain the signed app used only by automatic updates (see
[the identifier move](#moving-to-comtinkertankerclassroomwidgets)).

QR Code can optionally shorten a link before encoding it. If shortening fails or
takes more than 15 seconds, it displays the original URL's QR code so the lesson
can continue. School networks may block particular shortener domains; test the
result on student devices and select another provider if needed.

These runtime controls are desktop-only. The website retains its build-time
Short.io configuration and does not expose the provider picker or QR shortening.

## App identity and upgrades

Finder and macOS display the app as `Classroom Widgets`. The on-disk bundle filename remains `Classroom Widgets Dashboard.app` for upgrade-path compatibility. The bundle identifier is `com.tinkertanker.ClassroomWidgets`, which the iOS app also uses; releases up to v0.15.9 used `sg.tk.classroomwidgets`.

### Moving to `com.tinkertanker.ClassroomWidgets`

Every updater asks GitHub only for the latest release, and updaters up to v0.15.9 install only a `-macos.zip` with exactly their own identifier. So `pnpm macos:dmg` builds the app twice over and every release attaches three macOS assets:

- `ClassroomWidgets-v<version>-macos.dmg` and `ClassroomWidgets-v<version>-mac.zip`: the app as `com.tinkertanker.ClassroomWidgets`.
- `ClassroomWidgets-v<version>-macos.zip`: the same app with its identifier set to `sg.tk.classroomwidgets`, signed and notarised on its own.

Current updaters prefer `-mac.zip` and accept the move from `sg.tk.classroomwidgets` to `com.tinkertanker.ClassroomWidgets`, but refuse every other change of identifier, including the move back. An install on the new identifier only looks at `-mac.zip`. A Mac on v0.15.9 or earlier therefore installs the old-identifier `-macos.zip` from the first release with this change, and moves to the new identifier at the release after it. No separate bridge release is needed. A Mac that installs the DMG moves straight away.

Stop attaching `-macos.zip` only after deciding to stop supporting installs older than the first release with this change. Those Macs then fail to update and open the release page, where installing the DMG moves them. Say so in the release notes.

On its first launch as `com.tinkertanker.ClassroomWidgets`, the app copies the `sg.tk.classroomwidgets` preferences (settings, shortcuts and widget window positions) and its WebKit storage in `~/Library/WebKit/sg.tk.classroomwidgets`, which holds the widgets and their contents. It keeps anything the new identifier already has and runs once. If the widget copy fails, for example on a full disk, the app warns that changes in that session won't be saved and offers to quit; that launch starts with an empty temporary widget store, so the existing widgets don't appear until the next launch retries the copy. The login item and privacy permissions belong to the old identifier and are not copied, so teachers may need to turn on launch at login again, and macOS asks again for camera and screen recording access.

Before publishing the first release with this change, smoke-test the update paths from its archives: a v0.15.9 install must reach the new version on `sg.tk.classroomwidgets`, and an install of that build and a `com.tinkertanker.ClassroomWidgets` install must reach a later version on `com.tinkertanker.ClassroomWidgets` with their widgets intact.

Releases before 0.10.15 used `com.classroomwidgets.dashboard`. Preferences, login-item registration, and macOS permissions from those releases do not carry over automatically, so macOS may ask users to configure them again.

## Versioning

The desktop apps (macOS, Windows, Linux) share one version, independent of web deployments. The source of truth is the repo-root `version.json`. That version is written to `CFBundleShortVersionString`, the DMG filename, and the version label shown by the embedded teacher UI. `CFBundleVersion` is a separate monotonically increasing build number and defaults to a timestamp for release builds.

Releases are tagged `v<version>` and contain all platforms; see [Releasing](./RELEASING.md). Older `v0.10.x` / `macos-v*` tags remain valid historical macOS-only releases.

## Local development

Local app builds require macOS, Xcode, Node.js, and the repository's pnpm dependencies. From the repository root:

```bash
pnpm macos:run --verify
```

This builds the teacher assets and the Swift package in `packages/macos-dashboard`, writes `dist/Classroom Widgets Dashboard.app`, installs it to `/Applications`, opens it, and verifies that the `ClassroomWidgets` process is running. It replaces any app at the canonical installation path.

Other supported modes are `--debug`, `--logs`, and `--telemetry`; see `scripts/build_and_run.sh` for their exact behavior.

### Native regression checks

Build the teacher assets before running the native suite so the checkpoint tests
exercise real WKWebViews rather than skipping for missing web content. These tests
use non-persistent WebKit storage; they do not install the app or change its saved
workspace. On a shared Mac, coordinate with other build owners and keep jobs bounded.

```bash
pnpm --filter @classroom-widgets/teacher build:desktop
mkdir -p dist/macos-test-evidence
set -o pipefail
CLASSROOM_WIDGETS_WEB_ROOT="$PWD/packages/teacher/build" \
CLASSROOM_WIDGETS_TEST_EVIDENCE_DIR="$PWD/dist/macos-test-evidence" \
CW_SHORTCUT_SCREENSHOT_DIR="$PWD/dist/macos-test-evidence" \
swift test --package-path packages/macos-dashboard -j 2 \
  2>&1 | tee dist/macos-test-evidence/native.log
```

The checkpoint scenarios delay a List acknowledgement and suppress a sibling QR
checkpoint, then check the rebuilt text after reload and refused quit. Keyboard tests dispatch AppKit
events through the menu pipeline and translate installed German layout data without
selecting a different input source. Retain each run's log and inspect its PNGs before
using them as visual evidence: WebKit can return a transparent reload snapshot even
when the DOM and host-state assertions pass. Use separate evidence directories for
separate runs so later captures do not overwrite earlier ones. The tests do not
require changing the user's keyboard layout.

For Display capture resolution, use a disposable Mac with Screen Recording
authorized for the test runner:

```bash
CLASSROOM_WIDGETS_CAPTURE_TESTS=1 \
CLASSROOM_WIDGETS_TEST_EVIDENCE_DIR="$PWD/dist/display-resize-evidence" \
swift test --package-path packages/macos-dashboard -j 2 --filter DisplayCaptureResizeTests
```

This checks actual delivered pixel-buffer dimensions after debounced shrink/grow
bursts, retained capture ownership, asymmetric pointer mapping, and delayed native
configuration completions during source selection and close/reopen. It writes
`capture-resize.txt` and window PNGs. Only the placement guard is bypassed to allow
a one-screen runner; the real preview exclusion filter remains active. The
alternate source-selection descriptor is synthetic and is never captured. A real
backing-scale transition is checked only when screens with different scales are
available; otherwise the evidence explicitly marks it unexercised. Missing Screen
Recording permission skips the test, not proves it. Inspect the PNGs and separately
profile app/WindowServer CPU and memory on a controlled workload; fewer captured
pixels alone do not establish resource savings.

## Local DMG

Install [`create-dmg`](https://github.com/create-dmg/create-dmg), then run:

```bash
pnpm macos:dmg
```

This creates an ad hoc signed local package at `dist/ClassroomWidgets-v<version>-macos.dmg` and installs the built app to `/Applications/Classroom Widgets Dashboard.app`. The version comes from the repo-root `version.json`. Use this only for local packaging checks; it is not suitable for public download.

Both local and distribution packages contain `arm64` and `x86_64` executable slices.
The build fails before packaging if either slice is absent. `SWIFT_BUILD_JOBS`
defaults to 2 to limit compiler load on shared Macs.

For an unsigned build check without installing the app, creating a DMG or ZIP, or
accessing signing credentials:

```bash
RELEASE_ENV_FILE=/dev/null pnpm macos:dmg --build-only
xcrun lipo "dist/Classroom Widgets Dashboard.app/Contents/MacOS/ClassroomWidgets" -archs
xcrun vtool -show-build "dist/Classroom Widgets Dashboard.app/Contents/MacOS/ClassroomWidgets"
```

Expect both architectures and `minos 13.0` for each slice. `--build-only` cannot be
combined with distribution signing or notarisation. It is a build artifact, not a
public-download package; existing installed apps and packaged archives are untouched.

## Developer ID release

The authorized release host is `yjmbpro`. Use a live Amp runner on that Mac for
public builds; runner IDs are ephemeral, so select it by host or runner name.
It has the Developer ID signing identity, local notarization configuration,
Xcode toolchain, and `create-dmg` required by this workflow. Keep those
credentials on the Mac and never transfer them through an orb. Build from a
clean checkout pinned to the intended commit, without resetting or cleaning an
existing checkout that contains unrelated work.

Create an untracked `.env.release.local` with the authorized machine's signing and notarization configuration:

```bash
APPLE_SIGNING_IDENTITY="Developer ID Application: Tinkertanker (TEAMID)"
APPLE_TEAM_ID="TEAMID"
APPLE_API_KEY_PATH="/path/to/AuthKey_KEYID.p8"
APPLE_API_KEY_ID="KEYID"
APPLE_API_KEY_ISSUER_ID="ISSUER-UUID"
```

Build a signed DMG without notarizing it:

```bash
pnpm macos:dmg --distribution
```

Build, notarize, and staple a public-downloadable DMG:

```bash
pnpm macos:dmg --distribution --notarise
```

The distribution signature uses hardened runtime and `scripts/macos-distribution-entitlements.plist`, which includes camera access for the Visualiser widget. Successful builds replace the installed app before packaging the DMG.

## Validate a public artifact

Replace `<version>` with the release version, then verify the app, DMG, notarization staple, Gatekeeper assessment, and checksum:

```bash
codesign -dvvv --entitlements :- "dist/Classroom Widgets Dashboard.app"
codesign --verify --deep --strict --verbose=2 "dist/Classroom Widgets Dashboard.app"
for architecture in arm64 x86_64; do
  xcrun lipo "dist/Classroom Widgets Dashboard.app/Contents/MacOS/ClassroomWidgets" -verify_arch "$architecture"
done
codesign --verify --strict --verbose=2 "dist/ClassroomWidgets-v<version>-macos.dmg"
xcrun stapler validate "dist/ClassroomWidgets-v<version>-macos.dmg"
spctl -a -vv -t open --context context:primary-signature "dist/ClassroomWidgets-v<version>-macos.dmg"
shasum -a 256 "dist/ClassroomWidgets-v<version>-macos.dmg"
```

Mount the DMG and repeat the app identity and signature checks against its copy. Confirm that the built, installed, and mounted apps have the same bundle identifier, version, executable hash, and contents before publishing.

## Publish a release

The full cross-platform process is in [Releasing](./RELEASING.md). The macOS-specific part:

1. Once the `v<version>` tag is pushed and the Release workflow has created the GitHub release, check out that exact tag on an authorized Mac.
2. Build and validate the signed, notarized DMG (sections above).
3. Upload the DMG and both update ZIPs and add their SHA-256 values to the release description:

   ```bash
   VERSION="$(node -p "require('./version.json').version")"
   pnpm macos:dmg --distribution --notarise
   gh release upload "v${VERSION}" \
     "dist/ClassroomWidgets-v${VERSION}-macos.dmg" \
     "dist/ClassroomWidgets-v${VERSION}-mac.zip" \
     "dist/ClassroomWidgets-v${VERSION}-macos.zip"
   shasum -a 256 "dist/ClassroomWidgets-v${VERSION}-macos.dmg" \
     "dist/ClassroomWidgets-v${VERSION}-mac.zip" \
     "dist/ClassroomWidgets-v${VERSION}-macos.zip"
   ```

4. Verify the uploaded asset size and digest and the public download URL.

Alternatively configure the Apple signing secrets described in [Releasing](./RELEASING.md) so the workflow builds and attaches the DMG itself.

Publishing a release tag does not deploy the web application.
