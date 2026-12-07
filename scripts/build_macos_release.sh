#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT_DIR}"

RELEASE_ENV_FILE="${RELEASE_ENV_FILE:-.env.release.local}"
if [ -f "${RELEASE_ENV_FILE}" ]; then
  set -a
  # shellcheck disable=SC1090
  . "${RELEASE_ENV_FILE}"
  set +a
fi

APP_NAME="Classroom Widgets"
APP_BUNDLE_NAME="Classroom Widgets Dashboard"
PRODUCT_NAME="ClassroomWidgets"
BUNDLE_ID="com.tinkertanker.ClassroomWidgets"
# Updaters up to v0.15.9 only install an archive with their own identifier, so
# each release also ships the same app built as the old identifier. See
# docs/MACOS_DISTRIBUTION.md, "Moving to com.tinkertanker.ClassroomWidgets".
LEGACY_BUNDLE_ID="sg.tk.classroomwidgets"
MACOS_DIR="${ROOT_DIR}/packages/macos-dashboard"
APP_BUNDLE="${ROOT_DIR}/dist/${APP_BUNDLE_NAME}.app"
LEGACY_APP_DIR="${ROOT_DIR}/dist/macos-legacy-identifier"
LEGACY_APP_BUNDLE="${LEGACY_APP_DIR}/${APP_BUNDLE_NAME}.app"
INSTALL_APP_BUNDLE="/Applications/${APP_BUNDLE_NAME}.app"
APP_CONTENTS="${APP_BUNDLE}/Contents"
APP_MACOS="${APP_CONTENTS}/MacOS"
APP_RESOURCES="${APP_CONTENTS}/Resources"
WEB_RESOURCES="${APP_RESOURCES}/Web"
STAGING_DIR="${ROOT_DIR}/dist/macos-dmg-staging"
ENTITLEMENTS_PATH="${ROOT_DIR}/scripts/macos-distribution-entitlements.plist"
APP_ICON_PATH="${MACOS_DIR}/Sources/ClassroomWidgetsDashboard/Resources/AppIcon.icns"
VERSION="$(node -p "require('./version.json').version")"
BUILD_NUMBER="${BUILD_NUMBER:-$(date +%Y%m%d%H%M)}"
DMG_PATH="${DMG_PATH:-}"
ZIP_PATH="${ZIP_PATH:-${ROOT_DIR}/dist/${PRODUCT_NAME}-v${VERSION}-mac.zip}"
LEGACY_ZIP_PATH="${LEGACY_ZIP_PATH:-${ROOT_DIR}/dist/${PRODUCT_NAME}-v${VERSION}-macos.zip}"
SIGNING_IDENTITY="${APPLE_SIGNING_IDENTITY:-}"
DEVELOPMENT_TEAM="${APPLE_TEAM_ID:-}"
API_KEY_PATH="${APPLE_API_KEY_PATH:-}"
API_KEY_ID="${APPLE_API_KEY_ID:-}"
API_ISSUER_ID="${APPLE_API_KEY_ISSUER_ID:-}"
USE_DISTRIBUTION_SIGNING="${USE_DISTRIBUTION_SIGNING:-false}"
USE_NOTARISATION="${USE_NOTARISATION:-false}"
BUILD_ONLY="false"

usage() {
  cat <<'EOF'
Usage:
  ./scripts/build_macos_release.sh [options]

Options:
  --build <number>      CFBundleVersion value (default: timestamp)
  --output <path>       DMG output path
  --build-only          Build an unsigned universal app; do not install or package it
  --distribution        Sign app and DMG with a Developer ID Application identity
  --notarise            Submit the signed DMG for notarisation and staple it
  --notarize            Alias for --notarise
  --identity <name>     Developer ID Application identity
  --team <id>           Apple Developer Team ID
  --api-key <path>      App Store Connect API key (.p8) path
  --api-key-id <id>     App Store Connect API key ID
  --api-issuer <id>     App Store Connect issuer ID (omit for Individual keys)

Environment:
  .env.release.local is loaded automatically when present. Supported keys:
  APPLE_SIGNING_IDENTITY, APPLE_TEAM_ID, APPLE_API_KEY_PATH,
  APPLE_API_KEY_ID, APPLE_API_KEY_ISSUER_ID.
  SWIFT_BUILD_JOBS limits native build concurrency (default: 2).
EOF
}

trash_path() {
  local path="$1"
  if [ ! -e "${path}" ]; then
    return
  fi

  if command -v trash >/dev/null 2>&1; then
    trash "${path}"
    return
  fi

  local fallback_dir="${TMPDIR:-/tmp}/classroom-widgets-trash"
  mkdir -p "${fallback_dir}"
  mv "${path}" "${fallback_dir}/$(basename "${path}").$(date +%s)"
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --build)
      [[ -n "${2:-}" ]] || { echo "--build requires a value" >&2; usage; exit 1; }
      BUILD_NUMBER="$2"
      shift 2
      ;;
    --output)
      [[ -n "${2:-}" ]] || { echo "--output requires a value" >&2; usage; exit 1; }
      DMG_PATH="$2"
      shift 2
      ;;
    --build-only)
      BUILD_ONLY="true"
      shift
      ;;
    --distribution|--release|--sign)
      USE_DISTRIBUTION_SIGNING="true"
      shift
      ;;
    --notarise|--notarize)
      USE_NOTARISATION="true"
      USE_DISTRIBUTION_SIGNING="true"
      shift
      ;;
    --identity)
      [[ -n "${2:-}" ]] || { echo "--identity requires a value" >&2; usage; exit 1; }
      SIGNING_IDENTITY="$2"
      shift 2
      ;;
    --team)
      [[ -n "${2:-}" ]] || { echo "--team requires a value" >&2; usage; exit 1; }
      DEVELOPMENT_TEAM="$2"
      shift 2
      ;;
    --api-key)
      [[ -n "${2:-}" ]] || { echo "--api-key requires a value" >&2; usage; exit 1; }
      API_KEY_PATH="$2"
      shift 2
      ;;
    --api-key-id)
      [[ -n "${2:-}" ]] || { echo "--api-key-id requires a value" >&2; usage; exit 1; }
      API_KEY_ID="$2"
      shift 2
      ;;
    --api-issuer)
      [[ -n "${2:-}" ]] || { echo "--api-issuer requires a value" >&2; usage; exit 1; }
      API_ISSUER_ID="$2"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage
      exit 1
      ;;
  esac
done

DMG_PATH="${DMG_PATH:-${ROOT_DIR}/dist/${PRODUCT_NAME}-v${VERSION}-macos.dmg}"

if [ "${BUILD_ONLY}" = "true" ] && { [ "${USE_DISTRIBUTION_SIGNING}" = "true" ] || [ "${USE_NOTARISATION}" = "true" ]; }; then
  echo "--build-only cannot be combined with signing or notarisation." >&2
  exit 1
fi

if [ "${BUILD_ONLY}" = "false" ] && ! command -v create-dmg >/dev/null 2>&1; then
  echo "create-dmg not found. Install it with: brew install create-dmg" >&2
  exit 1
fi

if [ "${USE_DISTRIBUTION_SIGNING}" = "true" ]; then
  if [ -z "${SIGNING_IDENTITY}" ] || [ -z "${DEVELOPMENT_TEAM}" ]; then
    echo "Distribution signing requested, but identity/team are missing." >&2
    usage
    exit 1
  fi

  if ! security find-identity -p codesigning -v | grep -F "${SIGNING_IDENTITY}" >/dev/null; then
    echo "Signing identity not found in the keychain: ${SIGNING_IDENTITY}" >&2
    exit 1
  fi
fi

if [ "${USE_NOTARISATION}" = "true" ]; then
  if [ -z "${API_KEY_PATH}" ] || [ -z "${API_KEY_ID}" ]; then
    echo "Notarisation requested, but App Store Connect API key details are missing." >&2
    usage
    exit 1
  fi

  if [ ! -f "${API_KEY_PATH}" ]; then
    echo "App Store Connect API key not found at: ${API_KEY_PATH}" >&2
    exit 1
  fi
fi

mkdir -p "${ROOT_DIR}/dist"
trash_path "${APP_BUNDLE}"
if [ "${BUILD_ONLY}" = "false" ]; then
  trash_path "${STAGING_DIR}"
  trash_path "${DMG_PATH}"
  trash_path "${ZIP_PATH}"
  trash_path "${LEGACY_ZIP_PATH}"
  trash_path "${LEGACY_APP_DIR}"
fi

echo "Building teacher web assets"
pnpm --filter @classroom-widgets/teacher build:desktop

echo "Building universal macOS executable (Apple silicon and Intel)"
SWIFT_BUILD_ARGS=(--package-path "${MACOS_DIR}" -c release --arch arm64 --arch x86_64 -j "${SWIFT_BUILD_JOBS:-2}")
swift build "${SWIFT_BUILD_ARGS[@]}"

EXECUTABLE="$(swift build "${SWIFT_BUILD_ARGS[@]}" --show-bin-path)/${PRODUCT_NAME}"
for architecture in arm64 x86_64; do
  xcrun lipo "${EXECUTABLE}" -verify_arch "${architecture}"
done
mkdir -p "${APP_MACOS}" "${WEB_RESOURCES}"
cp "${EXECUTABLE}" "${APP_MACOS}/${PRODUCT_NAME}"
chmod +x "${APP_MACOS}/${PRODUCT_NAME}"
cp -R "${ROOT_DIR}/packages/teacher/build/." "${WEB_RESOURCES}/"
find "${WEB_RESOURCES}" -name '*.map' -delete
# The /about promo videos are web-only (about 7.7 MB). Keep the poster so the
# still frame renders if /about is opened in the app; the player falls back to it.
if [ -d "${WEB_RESOURCES}/promo" ]; then
  find "${WEB_RESOURCES}/promo" -maxdepth 1 -type f \( -name '*.webm' -o -name '*.mp4' \) -delete
fi
if [ -f "${APP_ICON_PATH}" ]; then
  cp "${APP_ICON_PATH}" "${APP_RESOURCES}/AppIcon.icns"
fi

cat > "${APP_CONTENTS}/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "https://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDisplayName</key>
  <string>${APP_BUNDLE_NAME}</string>
  <key>CFBundleExecutable</key>
  <string>${PRODUCT_NAME}</string>
  <key>CFBundleIdentifier</key>
  <string>${BUNDLE_ID}</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>CFBundleName</key>
  <string>${APP_BUNDLE_NAME}</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>${VERSION}</string>
  <key>CFBundleVersion</key>
  <string>${BUILD_NUMBER}</string>
  <key>LSApplicationCategoryType</key>
  <string>public.app-category.education</string>
  <key>LSHasLocalizedDisplayName</key>
  <true/>
  <key>LSMinimumSystemVersion</key>
  <string>13.0</string>
  <key>NSCameraUsageDescription</key>
  <string>Classroom Widgets uses the camera for the Visualiser widget.</string>
  <key>NSHighResolutionCapable</key>
  <true/>
  <key>NSPrincipalClass</key>
  <string>NSApplication</string>
</dict>
</plist>
PLIST

mkdir -p "${APP_RESOURCES}/en.lproj"
cat > "${APP_RESOURCES}/en.lproj/InfoPlist.strings" <<STRINGS
"CFBundleDisplayName" = "${APP_NAME}";
"CFBundleName" = "${APP_NAME}";
STRINGS

if [ "${BUILD_ONLY}" = "true" ]; then
  echo "Built unsigned universal app (not installed): ${APP_BUNDLE}"
  exit 0
fi

mkdir -p "${LEGACY_APP_DIR}"
cp -R "${APP_BUNDLE}" "${LEGACY_APP_BUNDLE}"
plutil -replace CFBundleIdentifier -string "${LEGACY_BUNDLE_ID}" "${LEGACY_APP_BUNDLE}/Contents/Info.plist"

for bundle in "${APP_BUNDLE}" "${LEGACY_APP_BUNDLE}"; do
  if [ "${USE_DISTRIBUTION_SIGNING}" = "true" ]; then
    echo "Signing ${bundle} with ${SIGNING_IDENTITY}"
    codesign --force --options runtime --timestamp --entitlements "${ENTITLEMENTS_PATH}" --sign "${SIGNING_IDENTITY}" "${bundle}"
  else
    echo "Applying ad hoc signature to ${bundle} for local packaging"
    codesign --force --deep --sign - "${bundle}"
  fi
  codesign --verify --deep --strict --verbose=2 "${bundle}"
done

echo "Installing app to ${INSTALL_APP_BUNDLE}"
trash_path "${INSTALL_APP_BUNDLE}"
cp -R "${APP_BUNDLE}" "${INSTALL_APP_BUNDLE}"

mkdir -p "${STAGING_DIR}"
cp -R "${APP_BUNDLE}" "${STAGING_DIR}/"

echo "Creating DMG at ${DMG_PATH}"
if ! create-dmg \
  --volname "${APP_NAME}" \
  --window-pos 200 120 \
  --window-size 560 360 \
  --icon-size 120 \
  --text-size 12 \
  --icon "${APP_BUNDLE_NAME}.app" 160 190 \
  --app-drop-link 390 190 \
  --hide-extension "${APP_BUNDLE_NAME}.app" \
  --no-internet-enable \
  "${DMG_PATH}" \
  "${STAGING_DIR}/"; then
  echo "create-dmg failed; retrying without Finder AppleScript prettifying." >&2
  trash_path "${DMG_PATH}"
  create-dmg \
    --skip-jenkins \
    --volname "${APP_NAME}" \
    --window-pos 200 120 \
    --window-size 560 360 \
    --icon-size 120 \
    --text-size 12 \
    --icon "${APP_BUNDLE_NAME}.app" 160 190 \
    --app-drop-link 390 190 \
    --hide-extension "${APP_BUNDLE_NAME}.app" \
    --no-internet-enable \
    "${DMG_PATH}" \
    "${STAGING_DIR}/"
fi

if [ "${USE_DISTRIBUTION_SIGNING}" = "true" ]; then
  echo "Signing DMG with ${SIGNING_IDENTITY}"
  codesign --force --options runtime --timestamp --sign "${SIGNING_IDENTITY}" "${DMG_PATH}"
  codesign --verify --strict --verbose=2 "${DMG_PATH}"
fi

notarise() {
  local NOTARY_CMD=(
    xcrun notarytool submit "$1"
    --key "${API_KEY_PATH}"
    --key-id "${API_KEY_ID}"
    --wait
  )

  if [ -n "${API_ISSUER_ID}" ]; then
    NOTARY_CMD+=(--issuer "${API_ISSUER_ID}")
  fi

  "${NOTARY_CMD[@]}"
}

if [ "${USE_NOTARISATION}" = "true" ]; then
  echo "Submitting DMG for notarisation"
  notarise "${DMG_PATH}"
  xcrun stapler staple "${DMG_PATH}"
  xcrun stapler validate "${DMG_PATH}"
  xcrun stapler staple "${APP_BUNDLE}"

  # The old-identifier copy has its own signature, so it needs its own ticket.
  echo "Submitting ${LEGACY_BUNDLE_ID} app for notarisation"
  LEGACY_NOTARY_ZIP="${LEGACY_APP_DIR}/notarise.zip"
  ditto -c -k --sequesterRsrc --keepParent "${LEGACY_APP_BUNDLE}" "${LEGACY_NOTARY_ZIP}"
  notarise "${LEGACY_NOTARY_ZIP}"
  rm -f "${LEGACY_NOTARY_ZIP}"
  xcrun stapler staple "${LEGACY_APP_BUNDLE}"
  xcrun stapler validate "${LEGACY_APP_BUNDLE}"
fi

echo "Creating update archive at ${ZIP_PATH}"
ditto -c -k --sequesterRsrc --keepParent "${APP_BUNDLE}" "${ZIP_PATH}"
echo "Creating ${LEGACY_BUNDLE_ID} update archive at ${LEGACY_ZIP_PATH}"
ditto -c -k --sequesterRsrc --keepParent "${LEGACY_APP_BUNDLE}" "${LEGACY_ZIP_PATH}"

trash_path "${STAGING_DIR}"
trash_path "${LEGACY_APP_DIR}"

echo "Built:"
echo "  - ${APP_BUNDLE}"
echo "  - ${INSTALL_APP_BUNDLE}"
echo "  - ${DMG_PATH}"
echo "  - ${ZIP_PATH}"
echo "  - ${LEGACY_ZIP_PATH}"
