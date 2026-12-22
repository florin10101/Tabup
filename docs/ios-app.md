# iOS app implementation guide

This is the source of truth for building the Tab Up iOS app. Follow it until the app is finished. The product decisions below are already made.

Workspace: `d:\Projects\We3dooh\Receiptly`.

## Outcome

`apps/mobile` becomes a new Capacitor iOS shell. A `WKWebView` loads the deployed Tab Up website at a phone width, so the screens are the live responsive mobile view. iOS-only chrome (splash, status bar, safe area, Liquid Glass controls) lives in this shell.

`apps/web` and `apps/backend` stay unchanged. The website is deployed and in daily use.

## Decisions

- iOS only. Do not add an Android project or Android plugins.
- Restart `apps/mobile`. The current Expo / React Native app is discarded. Do not port its screens, navigation, or API client.
- Do not edit `apps/web` while building this app. That includes the unused Capacitor stub already in `apps/web` (`capacitor.config.ts`, `CAPACITOR_README.md`, `@capacitor/*` dependencies, and the `mobile:build` / `mobile:ios` scripts). Leave that stub alone.
- Do not extract shared components out of `apps/web`.
- The iOS UI is the deployed website, not a second copy of the screens.
- Real iOS 26 Liquid Glass (`UIGlassEffect`) is used for the floating controls only. Sheets, dialogs, and page content stay HTML.
- Future website UI and behavior ship to the iOS app when the website is deployed. A new App Store binary is only for shell changes.

## Why the website is loaded remotely

Capacitor normally bundles a frontend build. This app does not, because packaging `apps/web` would require changing or forking the deployed frontend.

The shell sets Capacitor `server.url` to the production website (HTTPS). The page keeps its own origin, so existing API calls, Firebase auth cookies, and assets keep working. There is no service worker in `apps/web`.

Tradeoff, accepted: a production web deploy is immediately what iOS users see on the next cold launch. To hold iOS back, point `server.url` at a separate HTTPS origin and deploy the same web build there only when the iOS app should move. That origin is configured in `apps/mobile` only.

Do not ship a binary whose `server.url` is `localhost`.

## What the website already draws

These components are the layout to match. Read them before placing native controls. Do not modify them.

| Piece | File |
| --- | --- |
| Mobile launcher | `apps/web/src/components/assistant/assistant-launch-fabs.tsx` |
| When the launcher shows | `apps/web/src/components/assistant/assistant-shell.tsx` |
| Search pill that replaces the launcher | `apps/web/src/components/search/floating-search-bar.tsx` |
| Mobile dialogs / sheets | `apps/web/src/components/ui/responsive-dialog.tsx` |
| Viewport and safe area | `apps/web/index.html` (`viewport-fit=cover`) |

Mobile launcher geometry, below the `md` breakpoint:

- Left pill, `pl-4` from the screen edge, bottom padding `calc(max(0.75rem, env(safe-area-inset-bottom)) + footerInset + 0.375rem)`.
- Inside the pill, up to three 50×50 buttons: Open camera, add (label varies, default "Add expense"), Search. Camera and Search exist only on screens that pass those actions.
- Right side, `right-4`, a 52×52 "Ask AI assistant" button on the same bottom inset.
- The launcher is hidden while logged out, while the assistant or chats panel is open, while settings is open, while search is open, and while a page sets `footerInset !== 0`.
- Search open: the web `FloatingSearchBar` occupies the bottom. Leave that bar as HTML.

## Liquid Glass

`UIGlassEffect` is a UIKit effect. WebKit cannot apply it to HTML. CSS `backdrop-filter` is only a blur and is not an acceptable substitute for the floating controls.

Implement a small local Capacitor plugin under `apps/mobile` (Swift, iOS 26+). Do not take a dependency on an unmaintained third-party glass plugin unless it is verified against the current iOS SDK and still matches this spec.

The plugin draws native glass buttons above the WebView, in the same positions as the web launcher:

- Camera, add, and search as one glass group on the left.
- Ask AI as its own glass button on the right.
- On iOS 15–25, do not draw these native controls. The website's own buttons remain visible.
- On iOS 26+, hide only those website buttons with a stylesheet injected by the shell, then show the native glass buttons. The injected stylesheet lives in `apps/mobile`. It must not ship inside `apps/web`.
- A tap on a native button runs `click()` on the matching website button. Identify them by accessible name, not by CSS class: "Open camera", the add button's current name (it is not always "Add expense"), "Search", and "Ask AI assistant".
- Hide the native controls whenever the matching website button is not visible, including search mode, assistant open, settings, logged-out, and `footerInset` pages. An injected script should observe that visibility and notify the plugin. Do not poll forever.
- Do not rebuild the search field, sheets, or assistant as native views.

Optional, after the launcher works: the same injected stylesheet may give website sheets and dialogs a translucent surface. That surface is CSS. Do not block the app on it, and do not claim it is `UIGlassEffect`.

The website header stays a solid web header. Do not add a native navigation bar or a system tab bar. Either would change the layout.

## Shell behavior

- App name: Tab Up. Bundle id: choose the id already registered for this product. The unused web stub mentions `com.receiptly.app`; confirm the real App Store id before creating the Xcode target. Do not invent a second public app.
- Portrait. Light status bar content that stays readable on the website header. The website header is opaque white in light mode and the page can switch to dark; test both.
- Capacitor iOS `contentInset`: start with `never`. The website already pads with `env(safe-area-inset-*)`. `automatic` plus that padding double-insets the header. Confirm on a device with a home indicator and change it only if the safe area is missing.
- Splash screen while the first page load finishes, then hide it. Background `#ffffff`.
- Keyboard: use `@capacitor/keyboard` with body resize, and verify a mobile sheet with a focused input. The website already tracks the keyboard in `use-keyboard-open`.
- Camera and photo library usage strings are required so the website's existing `getUserMedia` / file picker can prompt. Add `NSCameraUsageDescription` and photo-library strings. Do not replace the website camera with a Capacitor Camera plugin; the page never calls that plugin.
- Contacts, clipboard, maps, and uploads stay on the website's current mobile-Safari behavior.
- Resume: do not reload the WebView on every foreground. That would wipe an open form. Reload on cold start. Reload after a long time in the background (several hours) only when no text field is focused.
- External http(s) links that leave the product (billing checkout included) open in the in-app browser or Safari, whichever the website already uses. Do not reimplement billing.

## Auth and other WebView risks

Test these on a real device before calling the app done. If one fails, record it. Do not fix it by editing `apps/web`.

- Email and password sign-in.
- Google sign-in. Popups and redirects often fail inside `WKWebView` even when they work in Safari. A shell-only workaround is allowed only if it does not require a website change. Otherwise stop and report it.
- Receipt camera capture, gallery pick, and document upload.
- A dialog with the keyboard open.
- Assistant open and close, and the glass buttons disappearing while it is open.
- Dark mode, if the website theme toggle is set to dark.
- A production page load with no cleartext exception.

App Store review can reject a binary that is only a browser of a website (guideline 4.2). The native glass controls, splash, and permissions are what make this a shell rather than a bookmark. Say that in the review notes, and provide a demo account.

## Toolchain

Use the current stable Capacitor release that supports the Xcode required by Apple's upload rules. As of December 2026 that is Capacitor 9 (Xcode 27, Node 24, iOS deployment target 16). Re-check https://capacitorjs.com/docs/reference/support-policy before installing, and use that current stable if it has moved.

This workspace is Windows. The Capacitor config, plugin sources, and injected script can be written here. Compiling, signing, and running on a simulator or device requires a Mac with Xcode. Do not claim the app works until it has been run there.

npm workspaces: keep `apps/mobile` as a workspace package. Root `npm run dev` runs Turbo `dev` in every package that defines it. The new package must not define a `dev` script that starts a server, or the root dev command will try to launch the iOS shell beside the website and API.

## `apps/mobile` shape

Replace the Expo app. Target layout:

```
apps/mobile/
  package.json          # Capacitor deps only. No Expo, React Native, or Firebase SDK.
  capacitor.config.ts
  ios/                  # generated Xcode project, committed
  src/                  # injected stylesheet, visibility script, tiny local web entry if Capacitor requires webDir
  plugins/capacitor-native-chrome/ # client NativeChrome plugin
  plugins/liquid-glass/ # shell inject (splash, keyboard, safe area)
  .env.example          # IOS_WEB_APP_URL=https://...
  README.md             # how to run on a Mac, nothing else
```

`capacitor.config.ts`:

- `appName`: `Tab Up`
- `webDir`: a tiny local folder Capacitor can sync (a one-page fallback that says the app could not reach Tab Up). The binary must not use that page as the product UI.
- `server.url`: `IOS_WEB_APP_URL` in local builds. Production builds bake the HTTPS production origin. `cleartext` only for an explicit local http URL, never for the store build.
- `ios.preferredContentMode`: `mobile`
- `ios.contentInset`: `never`, then verify on device as noted above
- Plugins: Splash Screen, Status Bar, Keyboard, App, and the local Liquid Glass plugin

Delete the Expo entry (`App.tsx`, `index.ts`, `app.json`, `src/screens`, `src/components`, `src/services`, Expo assets, and Expo-only docs such as `AGENTS.md` / `CLAUDE.md`). Do not delete this guide.

## Implementation order

1. Replace the Expo package with the Capacitor package and config. Confirm root `npm run dev` still starts only the website and backend.
2. Generate the iOS project (`npx cap add ios`) and load `IOS_WEB_APP_URL`. Confirm the responsive mobile site appears, including safe area and keyboard.
3. Run the device checklist in "Auth and other WebView risks". Fix only shell config (permissions, content inset, ATS, keyboard). Stop if a fix needs `apps/web`.
4. Add the Liquid Glass plugin and the injected hide/observe script. Verify the four actions, search mode, assistant open, settings, logged-out, and a page with a sticky footer.
5. On a Mac, run the same checklist on an iOS 26 device or simulator and on one older iOS version. Older iOS must show the website buttons and no native glass.
6. Write `apps/mobile/README.md` with the Mac build steps and the `IOS_WEB_APP_URL` variable. Do not copy secrets into git.

## After the app ships

Website UI and behavior:

1. Deploy `apps/web` the usual way.
2. Cold-launch the iOS app and check the changed screen at phone width.

No `apps/mobile` change and no App Store upload.

Ship a new iOS binary only when:

- The floating controls move or change accessible names, and the glass buttons no longer line up or no longer receive the right `click()`.
- The injected sheet stylesheet no longer matches the website dialogs, if that stylesheet was added.
- The shell needs a new permission or native capability the WebView does not already provide.

That native capability still will not run unless the website calls it. Adding that call is a website change and is outside this app. Do not add it as part of an iOS task.

## Out of scope

- Any edit under `apps/web` or `apps/backend`.
- Android.
- Rebuilding screens, the assistant, settings, or billing in native or in a second React tree.
- Continuing the Capacitor files inside `apps/web`. Those are a leftover from the old v0 Next.js prototype (`output: 'export'` into `out/`). The production app is Vite and never imported Capacitor.
- Admin pages.
- Using the Expo app as a reference implementation. The website's mobile layout is the reference.
