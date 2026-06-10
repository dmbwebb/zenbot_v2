#!/usr/bin/env bash
# Build, sign, and upload ZenBot to TestFlight via the App Store Connect API.
# One-time prerequisite: create the app record in App Store Connect (UI only):
#   appstoreconnect.apple.com → Apps → + → New App → iOS, name "ZenBot",
#   bundle ID com.duncanwebb.zenbot (register it there if not listed), SKU "zenbot".
# Then: bump CFBundleVersion in project.yml and run ./testflight.sh
# Same Admin-role ASC key setup as lifecoach/ios (see that script's notes).
set -euo pipefail
cd "$(dirname "$0")"
ASC_KEY_ID="${ASC_KEY_ID:-3YYA8849WY}"
ASC_ISSUER_ID="${ASC_ISSUER_ID:-d7915ba0-4ecc-493a-97b3-32aa61023bb0}"
ARCHIVE="build/ZenBot.xcarchive"
IPA_DIR="build/ipa"
AUTH=(
  -authenticationKeyPath "$HOME/.appstoreconnect/private_keys/AuthKey_${ASC_KEY_ID}.p8"
  -authenticationKeyID "$ASC_KEY_ID"
  -authenticationKeyIssuerID "$ASC_ISSUER_ID"
)
./sync_webapp.sh
xcodegen generate
echo "▸ Archiving (Release, signing for team 3747L2898S)…"
xcodebuild -project ZenBot.xcodeproj -scheme ZenBot \
  -configuration Release -destination 'generic/platform=iOS' \
  -archivePath "$ARCHIVE" -allowProvisioningUpdates \
  "${AUTH[@]}" \
  clean archive
echo "▸ Exporting + uploading to App Store Connect…"
xcodebuild -exportArchive -archivePath "$ARCHIVE" -exportPath "$IPA_DIR" \
  -exportOptionsPlist ExportOptions.plist -allowProvisioningUpdates \
  "${AUTH[@]}"
echo "✓ Uploaded. TestFlight processing takes ~5-15 min, then install via the TestFlight app."
