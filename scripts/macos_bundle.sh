# shellcheck shell=bash
# Sourced by build_and_run.sh and build_macos_release.sh. Callers set ROOT_DIR,
# APP_NAME, APP_BUNDLE_NAME, PRODUCT_NAME, BUNDLE_ID, VERSION, APP_CONTENTS,
# APP_MACOS, APP_RESOURCES and APP_ICON_PATH before calling these functions.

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

# Usage: assemble_app_bundle <executable> <build-number>
assemble_app_bundle() {
  local executable="$1"
  local build_number="$2"
  local web_resources="${APP_RESOURCES}/Web"

  mkdir -p "${APP_MACOS}" "${web_resources}"
  cp "${executable}" "${APP_MACOS}/${PRODUCT_NAME}"
  chmod +x "${APP_MACOS}/${PRODUCT_NAME}"
  cp -R "${ROOT_DIR}/packages/teacher/build/." "${web_resources}/"
  find "${web_resources}" -name '*.map' -delete
  # The /about promo videos are web-only (about 7.7 MB). Keep the poster so the
  # still frame renders if /about is opened in the app; the player falls back to it.
  if [ -d "${web_resources}/promo" ]; then
    find "${web_resources}/promo" -maxdepth 1 -type f \( -name '*.webm' -o -name '*.mp4' \) -delete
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
  <string>${build_number}</string>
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
}
