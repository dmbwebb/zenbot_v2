# Aware iOS (TestFlight wrapper)

Formerly ZenBot: the home-screen name (`CFBundleDisplayName`) is now **Aware**, but the
Xcode project, scheme, targets, bundle ID `com.duncanwebb.zenbot`, and the App Store Connect
record keep the `ZenBot` name.

SwiftUI + WKWebView shell that bundles the web app (including the private
`kb/readings.json`) and adds what a PWA can't do on iOS: **audio keeps playing with
the screen locked** (AVAudioSession `.playback` + `audio` background mode), and journal
storage lives in the app container (no Safari 7-day eviction).

The web app is served over a custom `zenbot://` scheme (`BundleSchemeHandler`) rather
than `file://`, because `fetch()` silently fails on `file://` in WKWebView.

## One-time setup (manual, ~2 min)

Create the app record in App Store Connect (the ASC API cannot do this):
1. [appstoreconnect.apple.com](https://appstoreconnect.apple.com) → Apps → **+** → New App
2. Platform iOS · Name **ZenBot** · Bundle ID **com.duncanwebb.zenbot**
   (register the bundle ID on the same page if it's not in the dropdown) · SKU `zenbot`
3. After the first upload: TestFlight tab → add yourself as an internal tester.

Signing uses the same Admin-role ASC key as `lifecoach/ios`
(`~/.appstoreconnect/private_keys/AuthKey_3YYA8849WY.p8`).

## Ship a build

```bash
cd ios
# bump CFBundleVersion in project.yml, then:
./testflight.sh    # sync web app → xcodegen → archive → upload
```

## Run in the simulator

```bash
./sync_webapp.sh && xcodegen generate
xcodebuild -project ZenBot.xcodeproj -scheme ZenBot \
  -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath DerivedData CODE_SIGNING_ALLOWED=NO build
xcrun simctl install booted DerivedData/Build/Products/Debug-iphonesimulator/ZenBot.app
xcrun simctl launch booted com.duncanwebb.zenbot
```

## Notes

- `ZenBot/WebApp/` is a synced **copy** (gitignored) — edit the web app at the repo
  root, never here. `sync_webapp.sh` refreshes it.
- After changing web files, re-run `sync_webapp.sh` + rebuild to see changes in the app.
- Verify on a real device that audio continues when the screen locks (simulators
  don't faithfully reproduce background-audio behavior).
