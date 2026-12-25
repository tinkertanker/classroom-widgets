#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

RELEASE_ENV_FILE="${RELEASE_ENV_FILE:-.env.release.local}"
if [ -f "$RELEASE_ENV_FILE" ]; then
  set -a
  # shellcheck disable=SC1090
  . "$RELEASE_ENV_FILE"
  set +a
fi

APP_NAME="Classroom Widgets"
APP_BUNDLE_NAME="Classroom Widgets Dashboard"
PRODUCT_NAME="ClassroomWidgets"
LEGACY_PRODUCT_NAME="ClassroomWidgetsDashboard"
BUNDLE_ID="com.tinkertanker.ClassroomWidgets"
APP_BUNDLE="$ROOT_DIR/dist/$APP_BUNDLE_NAME.app"
APP_CONTENTS="$APP_BUNDLE/Contents"
APP_MACOS="$APP_CONTENTS/MacOS"
APP_RESOURCES="$APP_CONTENTS/Resources"
MACOS_DIR="$ROOT_DIR/packages/macos-dashboard"
INSTALL_APP_BUNDLE="/Applications/$APP_BUNDLE_NAME.app"
ENTITLEMENTS_PATH="$ROOT_DIR/scripts/macos-distribution-entitlements.plist"
APP_ICON_PATH="$MACOS_DIR/Sources/ClassroomWidgetsDashboard/Resources/AppIcon.icns"
VERSION="$(node -p "require('./version.json').version")"
SIGNING_IDENTITY="${APPLE_SIGNING_IDENTITY:-}"
MODE="${1:-run}"

case "$MODE" in
  run|--debug|debug|--logs|logs|--telemetry|telemetry|--verify|verify) ;;
  *)
    echo "usage: $0 [run|--debug|--logs|--telemetry|--verify]" >&2
    exit 2
    ;;
esac

pkill -x "$PRODUCT_NAME" 2>/dev/null || true
pkill -x "$LEGACY_PRODUCT_NAME" 2>/dev/null || true

# shellcheck source=scripts/macos_bundle.sh
. "$ROOT_DIR/scripts/macos_bundle.sh"

detect_signing_identity() {
  if [ -n "$SIGNING_IDENTITY" ]; then
    return
  fi

  SIGNING_IDENTITY="$(security find-identity -p codesigning -v 2>/dev/null | awk -F'\"' '/Developer ID Application:/{ print $2; exit }')"
}

pnpm --filter @classroom-widgets/teacher build:desktop

swift build --package-path "$MACOS_DIR" -c debug

EXECUTABLE="$MACOS_DIR/.build/debug/$PRODUCT_NAME"
trash_path "$APP_BUNDLE"
assemble_app_bundle "$EXECUTABLE" 1

detect_signing_identity
if [ -n "$SIGNING_IDENTITY" ]; then
  codesign --force --options runtime --timestamp --entitlements "$ENTITLEMENTS_PATH" --sign "$SIGNING_IDENTITY" "$APP_BUNDLE"
else
  codesign --force --deep --sign - "$APP_BUNDLE"
fi

codesign --verify --deep --strict --verbose=2 "$APP_BUNDLE"

install_app() {
  trash_path "$INSTALL_APP_BUNDLE"
  cp -R "$APP_BUNDLE" "$INSTALL_APP_BUNDLE"
}

open_app() {
  install_app
  /usr/bin/open -n "$INSTALL_APP_BUNDLE"
}

case "$MODE" in
  run)
    open_app
    ;;
  --debug|debug)
    lldb -- "$APP_MACOS/$PRODUCT_NAME"
    ;;
  --logs|logs)
    open_app
    /usr/bin/log stream --info --style compact --predicate "process == \"$PRODUCT_NAME\""
    ;;
  --telemetry|telemetry)
    open_app
    /usr/bin/log stream --info --style compact --predicate "subsystem == \"$BUNDLE_ID\""
    ;;
  --verify|verify)
    open_app
    sleep 2
    pgrep -x "$PRODUCT_NAME" >/dev/null
    echo "$PRODUCT_NAME is running from $INSTALL_APP_BUNDLE"
    ;;
esac
