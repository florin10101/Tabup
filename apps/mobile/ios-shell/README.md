# iOS app-target drop-ins

The Windows checkout has no generated `ios/` Xcode project. After `npx cap add ios` on a Mac, copy these files into the App target so the production shell matches the client Liquid Glass build.

Keep Capacitor 9. Do not copy the POC `Package.swift` (it pins Capacitor 6).

## Files

| This folder | Destination after `npx cap add ios` |
| --- | --- |
| `SafeAreaContainerViewController.swift` | `ios/App/App/` |
| `SceneDelegate.swift` | `ios/App/App/` |
| `Info.plist` | merge keys into `ios/App/App/Info.plist` (do not blindly replace if Xcode already wrote signing keys) |
| `Main.storyboard` | `ios/App/App/Base.lproj/Main.storyboard` — root controller class must be `SafeAreaContainerViewController` |
| `Assets.xcassets/LaunchLogo.imageset` | `ios/App/App/Assets.xcassets/LaunchLogo.imageset` |

`SafeAreaContainerViewController` owns splash handoff, keyboard lift for native fields, status-bar color tracking, 120 Hz WebKit flags, and the offline banner. Native chrome itself is the `capacitor-native-chrome` plugin (`NativeChrome`), not this file.

## Storyboard

The root view controller custom class must be `SafeAreaContainerViewController` (module `App`), not `CAPBridgeViewController`. The container hosts Capacitor’s bridge edge-to-edge.

## Info.plist keys to keep

- `UIApplicationSceneManifest` with `SceneDelegate`
- `UIViewControllerBasedStatusBarAppearance` = true
- `CADisableMinimumFrameDurationOnPhone` = true
- Camera / photo library usage strings
- Portrait-only iPhone orientations
