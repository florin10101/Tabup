# capacitor-native-chrome

Capacitor plugin (`NativeChrome`) that draws Tab Up's chrome slots as native iOS controls
(Liquid Glass on iOS 26, system material before that) on top of the web view.

The web side is already done: `NativeSlot` publishes slot descriptors through
`lib/native/bridge.ts`. This plugin is the native half of that contract.

## Install

1. Put this folder in the repo (already at `native/capacitor-native-chrome`).
2. Link it and sync:

   ```bash
   pnpm add link:./native/capacitor-native-chrome
   npx cap sync ios
   ```

3. In Xcode, set the App target's iOS Deployment Target to **15.0** or higher
   (the plugin uses `UIButton.Configuration` and `keyboardLayoutGuide`).
4. Build with **Xcode 26** to get real Liquid Glass. Older Xcode still compiles and
   falls back to system materials.

No `AppDelegate` or `Info.plist` changes are needed; Capacitor discovers the plugin
from `package.json` -> `capacitor.ios.src`.

## Contract

| Direction | Name | Payload |
| --- | --- | --- |
| web -> native | `update({ slots })` | full list of live slots; native diffs by `id` |
| native -> web | `action` | `{ id }` on tap, or on Return in an input slot |
| native -> web | `input` | `{ id, value }` on every keystroke in an input slot |
| native -> web | `insets` | `{ top, bottom }` in CSS px, measured from the safe-area edge |

## Placement

Native decides placement from the group name (`ChromeLayout.swift`). Exact names are in
`ChromeLayout.overrides`; everything else is inferred.

| Group | Region | Style |
| --- | --- | --- |
| `*.header.leading`, `header.leading` | top leading | separate glass buttons |
| `*.header.trailing`, `header.trailing`, `chats.header`, `chats.header.trailing` | top trailing | separate glass buttons |
| `home.tabs` | below the header, full width | system segmented control (Liquid Glass thumb on iOS 26) |
| `floating.leading` | bottom leading | one capsule (camera / + / search) |
| `floating.trailing` | bottom trailing | prominent glass button |
| `search.bar`, `assistant.composer` | bottom, full width | one capsule with a native text field |
| `*.footer.leading` / `*.footer.trailing` | bottom leading / trailing | separate glass buttons |
| `*.footer` | bottom, full width | equal-width buttons |
| `camera.controls.*` | bottom leading / center / trailing | center is the large shutter |

To move a group, edit the `overrides` table. Unknown groups fall back to bottom center.

## Notes

- Hidden slots (`hidden: true`) are removed natively; the web control stays mounted and inert.
- While an input slot is focused, native ignores web echoes of the value unless it is empty
  (a clear), so typing never fights the round trip.
- This was written without a Swift toolchain in the loop. If Xcode reports a Liquid Glass API
  name mismatch, the only places that touch iOS 26 APIs are `Glass.swift` and the
  `#if compiler(>=6.2)` blocks.
