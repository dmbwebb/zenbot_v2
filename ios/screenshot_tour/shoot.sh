#!/usr/bin/env bash
# Simulator screenshot tour: builds the Debug app, then for every scene launches it
# with fixture.js + scenes/<scene>.js (via the Debug-only -AwareDebugJSFile hook)
# and saves a real device screenshot.
#   ./shoot.sh <sim-udid> <outdir> [--no-build] [scene-glob]
set -euo pipefail
cd "$(dirname "$0")"
SIM="${1:?simulator udid}"
OUT="${2:?output dir}"
BUILD=1
[ "${3:-}" = "--no-build" ] && { BUILD=0; shift; }
GLOB="${3:-*}"
mkdir -p "$OUT"
# xcodebuild test leaves the simulator shut down; install/launch need it booted.
xcrun simctl boot "$SIM" 2>/dev/null || true
xcrun simctl bootstatus "$SIM" >/dev/null
APP=../DerivedData/Build/Products/Debug-iphonesimulator/ZenBot.app
if [ "$BUILD" = 1 ]; then
  (cd .. && ./sync_webapp.sh >/dev/null && xcodegen generate >/dev/null &&
   xcodebuild -project ZenBot.xcodeproj -scheme ZenBot -configuration Debug \
     -destination "id=$SIM" -derivedDataPath DerivedData CODE_SIGNING_ALLOWED=NO \
     build -quiet 2>&1 | grep -E "error|BUILD" || true)
  xcrun simctl install "$SIM" "$APP"
fi
TMP=$(mktemp -d)
for scene in scenes/$GLOB.js; do
  name=$(basename "$scene" .js)
  cat fixture.js "$scene" > "$TMP/$name.js"
  xcrun simctl terminate "$SIM" com.duncanwebb.zenbot 2>/dev/null || true
  xcrun simctl launch "$SIM" com.duncanwebb.zenbot -AwareDebugJSFile "$TMP/$name.js" >/dev/null
  sleep "${SHOT_DELAY:-4}"
  xcrun simctl io "$SIM" screenshot --type=png "$OUT/$name.png" >/dev/null 2>&1
  echo "shot $name"
done
