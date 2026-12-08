#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_NAME="风翮 WINDWINGS STAGE.app"
APP_DIR="/Applications/${APP_NAME}"
DESKTOP_LINK="${HOME}/Desktop/${APP_NAME}"
EXEC_NAME="WindwingsStage"
ICONSET_TMP="/tmp/windwings_appicon.iconset"

export PATH="${HOME}/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:${PATH}"

echo "[1/6] Type-checking & building production web bundle..."
cd "${PROJECT_DIR}"
./node_modules/.bin/tsc --noEmit
./node_modules/.bin/vite build

echo "[2/6] Preparing macOS .app bundle structure at ${APP_DIR}..."
rm -rf "${APP_DIR}"
mkdir -p "${APP_DIR}/Contents/MacOS"
mkdir -p "${APP_DIR}/Contents/Resources/web/server"

echo "[3/6] Bundling dist/ and local relay server inside .app..."
cp -R "${PROJECT_DIR}/dist" "${APP_DIR}/Contents/Resources/web/dist"
cp "${PROJECT_DIR}/server/serve-dist.mjs" "${APP_DIR}/Contents/Resources/web/server/serve-dist.mjs"
cp "${PROJECT_DIR}/server/phone-page.html" "${APP_DIR}/Contents/Resources/web/server/phone-page.html"

echo "[4/6] Generating Windwings macOS AppIcon.icns..."
rm -rf "${ICONSET_TMP}"
swift "${PROJECT_DIR}/macos/gen-icon.swift" "${ICONSET_TMP}"
iconutil -c icns "${ICONSET_TMP}" -o "${APP_DIR}/Contents/Resources/AppIcon.icns"
rm -rf "${ICONSET_TMP}"

echo "[5/6] Compiling native Apple Silicon macOS executable (Swift + WebKit)..."
swiftc \
  -swift-version 5 \
  -O \
  -framework AppKit \
  -framework WebKit \
  "${PROJECT_DIR}/macos/WindwingsStageApp.swift" \
  -o "${APP_DIR}/Contents/MacOS/${EXEC_NAME}"

cat > "${APP_DIR}/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>zh_CN</string>
  <key>CFBundleDisplayName</key>
  <string>风翮 WINDWINGS STAGE</string>
  <key>CFBundleExecutable</key>
  <string>WindwingsStage</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon</string>
  <key>CFBundleIdentifier</key>
  <string>com.windwings.stage</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>风翮 WINDWINGS STAGE</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>1.1.0</string>
  <key>CFBundleVersion</key>
  <string>110</string>
  <key>LSMinimumSystemVersion</key>
  <string>14.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
  <key>NSCameraUsageDescription</key>
  <string>风翮舞台需要访问摄像头或 OBS 虚拟相机以实时捕捉演出现场人像。</string>
  <key>NSMicrophoneUsageDescription</key>
  <string>风翮舞台需要访问麦克风以实时驱动舞台音频可视化特效。</string>
  <key>NSLocalNetworkUsageDescription</key>
  <string>风翮舞台需要访问局域网以连接手机无线图传与本地 OBS WebSocket。</string>
  <key>NSAppTransportSecurity</key>
  <dict>
    <key>NSAllowsLocalNetworking</key>
    <true/>
  </dict>
</dict>
</plist>
PLIST

echo "[6/6] Code signing & placing Desktop double-click shortcut..."
codesign --force --deep --sign - "${APP_DIR}"
codesign -v "${APP_DIR}"

rm -rf "${DESKTOP_LINK}"
ln -s "${APP_DIR}" "${DESKTOP_LINK}"
touch "${APP_DIR}"

echo "✅ Successfully built: ${APP_DIR}"
echo "✅ Desktop shortcut ready: ${DESKTOP_LINK}"
