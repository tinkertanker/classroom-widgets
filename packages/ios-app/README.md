# Classroom Widgets for iPhone

The native iOS Classroom Widgets app targets iOS 17 and uses the bundle identifier `com.tinkertanker.ClassroomWidgets`, which the macOS app is also moving to. Its first widget is the timer, built from the design handoff in [PR #303](https://github.com/tinkertanker/classroom-widgets/pull/303). While the timer is the only widget, the app opens straight into it.

## Run

Open `ClassroomWidgets.xcodeproj`, select the shared `ClassroomWidgets` scheme and an iPhone Simulator, then press Run. To install on a physical device, select a development team under **Signing & Capabilities**.

Development builds made before the move to `com.tinkertanker.ClassroomWidgets` used `com.tinkertanker.classroomwidgets.timer` or `sg.tk.classroomwidgets`. They install as separate apps, so their saved timer and sound settings don't carry over. Delete them from the device or Simulator. No build on those IDs was released.

## Test

```sh
swift test --package-path packages/ios-app/Core
xcodebuild test \
  -project packages/ios-app/ClassroomWidgets.xcodeproj \
  -scheme ClassroomWidgets \
  -destination 'platform=iOS Simulator,name=iPhone 16' \
  CODE_SIGNING_ALLOWED=NO
```

The Swift package tests countdown state, deadline restoration, duration edits, quick-add limits, end-time selection, notification scheduling delays, and display formatting. The Xcode UI tests exercise full-face focus mode, controls staying visible through a sound sheet, and controls returning at expiry.
