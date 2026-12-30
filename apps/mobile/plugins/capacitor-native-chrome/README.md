# capacitor-native-chrome

Capacitor plugin (`NativeChrome`) that draws Tab Up's chrome slots as native iOS controls
(Liquid Glass on iOS 26, system material before that) on top of the web view.

The web side lives in `apps/web`: `NativeSlot` publishes slot descriptors through
`src/lib/native/bridge.ts`. This plugin is the native half of that contract.

Linked from `apps/mobile` as `file:plugins/capacitor-native-chrome`. Capacitor 9
(`Package.swift` depends on `ionic-team/capacitor` 9.x). Do not replace that
manifest with the POC Capacitor 6 package.

## Install

Already linked from `apps/mobile/package.json`. On a Mac:

```bash
cd apps/mobile
npx cap sync ios
npx cap open ios
```

Build with **Xcode 26** for real Liquid Glass. Older Xcode still compiles and
falls back to system materials.

## Contract

| Direction | Name | Payload |
| --- | --- | --- |
| web -> native | `update({ slots })` | full list of live slots; native diffs by `id` |
| tracker -> native | `layout({ items, scrollX, scrollY })` | placeholder geometry (also posted via `nativeChromeLayout`) |
| native -> web | `action` | `{ id }` on tap, or on Return in an input slot |
| native -> web | `input` | `{ id, value }` on every keystroke in an input slot |
| native -> web | `insets` | `{ top, bottom }` in CSS px, measured from the safe-area edge |

`ChromeTracker.swift` injects a script that finds each `NativeSlot` placeholder
(`span.contents[inert]`) and reports its frame. Native draws the control on
that rect and can replay CSS slides with Core Animation. Fallback placement
from group names is in `ChromeLayout.swift` until the first geometry report.

## Placement (fallback before geometry)

| Group | Region | Style |
| --- | --- | --- |
| `*.header.leading`, `header.leading` | top leading | separate glass buttons |
| `*.header.trailing`, `header.trailing`, `chats.header` | top trailing | separate glass buttons |
| `home.tabs` | top center (geometry puts it under the header, full width) | segmented |
| `floating.leading` | bottom leading | one capsule (camera / + / search) |
| `floating.trailing` | bottom trailing | prominent glass button |
| `search.bar`, `assistant.composer` | bottom, full width | one capsule with a native text field |
| `*.footer.leading` / `*.footer.trailing` | bottom leading / trailing | separate glass buttons |
| `*.footer` | bottom, full width | equal-width buttons |
| `camera.controls.*` | bottom leading / center / trailing | center is the large shutter |

## Notes

- Hidden slots (`hidden: true`) are not published; the web control stays mounted.
- While an input slot is focused, native ignores web echoes of the value unless it is empty
  (a clear), so typing never fights the round trip.
- `assistant.attach` opens a native Photo Library / Camera / Files menu and delivers
  the picked files to the web `<input type="file">`.
- A left-edge swipe pops any screen that has a header back button.
- If Xcode reports a Liquid Glass API name mismatch, the only places that touch iOS 26 APIs
  are `Glass.swift` and the `#if compiler(>=6.2)` blocks.
