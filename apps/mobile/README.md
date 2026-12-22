# Tab Up iOS shell

Capacitor iOS app that loads the deployed Tab Up website in a `WKWebView`. Screens stay on the website; this package only owns the shell (splash, status bar, keyboard, permissions, Liquid Glass chrome on iOS 26+).

## Configure

```bash
cd apps/mobile
cp .env.example .env
```

Set `IOS_WEB_APP_URL` to the HTTPS start URL the WebView should load (production default is `https://tabup.co/auth/login`, so cold launch skips the marketing page). Do not ship a binary whose URL is `localhost`.

Confirm the App Store bundle id before the first Xcode archive. This package uses `com.receiptly.app` (same as the unused web stub). Change `appId` in `capacitor.config.ts` only if App Store Connect already uses a different id.

## MacinCloud commands

Requires **macOS**, **Node 24+** (Capacitor 9 CLI refuses older Node), and **Xcode 27+**.

The Windows checkout intentionally has no `ios/` folder. `npx cap add ios` cannot finish there (Capacitor CLI needs Node 24, and the iOS platform needs a Mac). Create it on MacinCloud:

```bash
cd apps/mobile
npm install
npx cap add ios
npx cap sync ios
npx cap open ios
```

In Xcode:

1. Set the development team and signing for the App target.
2. Add privacy strings to `ios/App/App/Info.plist`:
   - `NSCameraUsageDescription` — Tab Up needs the camera to capture receipts.
   - `NSPhotoLibraryUsageDescription` — Tab Up needs photo access to attach receipt images.
   - Optionally `NSPhotoLibraryAddUsageDescription` if saving images is enabled later.
3. Restrict orientations to portrait (`UISupportedInterfaceOrientations` → `UIInterfaceOrientationPortrait` only).
4. Confirm `ios.contentInset` stays `never` unless a home-indicator device is missing safe-area padding.
5. Run on a simulator or device. Cold launch should show the live mobile website, then hide the white splash.

After later shell changes:

```bash
cd apps/mobile
npx cap sync ios
npx cap open ios
```

## Liquid Glass

The `NativeChrome` plugin (same `tabup-liquid-glass` package) ships in **default web state**: `supportedGroups` is empty, so the website keeps its HTML chrome and no Liquid Glass overlay is attached. Component slots remain wired in the web app. To swap selectively, list group names in `supportedGroups` (or use `"*"` for every slot); the website then hides and publishes only those groups, and the overlay draws them on iOS 26+. There is no `ios/` folder in this checkout; create a fresh one on the Mac with the commands above so Xcode picks up `NativeChrome`. Then set the development team again. The bundle id stays `com.receiptly.app`.

`src/tabup-shell-inject.js` still hides the splash, tracks the keyboard, and pads the status bar. It is no longer paired with `tabup-launcher-inject.js`. Keep the shell script copy under `plugins/liquid-glass/ios/Sources/LiquidGlassPlugin/assets/` identical to `src/tabup-shell-inject.js`.

## Out of scope here

Do not edit `apps/web` or `apps/backend` for this shell. Do not add Android. Website UI changes ship by deploying the website, not by rebuilding this app, unless shell chrome itself changes.