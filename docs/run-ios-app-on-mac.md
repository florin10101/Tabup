# Run the Tab Up iOS app on a Mac (Xcode)

This guide walks you through opening the Tab Up iOS app in Xcode for the first time.

You do **not** need deep technical knowledge. Follow the steps in order. Each command includes:

- **Where** to run it (which folder)
- **What to type**
- **What it does** (in plain English)

---

## Before you start

Make sure these are already true:

1. The project is cloned on your Mac at:

   `~/Desktop/Projects/Tabup`

    (That is the same as `Desktop/Projects/Tabup`.)
2. You already copied environment (`.env`) files into:
   - `apps/web`
   - `apps/backend`
3. You still need a `.env` file inside `apps/mobile` (this guide creates that).
4. Your Mac has:
   - **Xcode** installed (from the Mac App Store)
   - **Node.js 24 or newer** (Capacitor 9 needs this)

### About Terminal (read this once)

You only need to open Terminal **once** for this guide.

1. Open **Terminal** (Spotlight → type `Terminal` → Enter).
2. Keep that same window open for every step below.
3. When a step says **same Terminal**, just type the next command there. Do **not** open another Terminal window.
4. Open a **new** Terminal window only when a step says so (or if you closed the old one by mistake).

If you close Terminal mid-way, open it again and use the `cd ...` command in that step to get back to the right folder.

Tip: after any command, if something fails, copy the error text and check the [troubleshooting](#if-npm-install-fails-on-mac-package-manager-version) section at the end.

---

## Step 1 — Create the mobile environment file

The iOS app is a shell that opens a website URL inside the phone app. That URL comes from a `.env` file in the mobile folder.

**Same Terminal.** Go into the mobile folder and create the env file:

```bash
cd ~/Desktop/Projects/Tabup/apps/mobile
cp .env.example .env
```

**What this does:**

- `cd .../apps/mobile` — goes into the mobile app folder
- `cp .env.example .env` — copies the example file into a real `.env` file that the app will read

### Set the URL the app should open

**Same Terminal** (you should still be in `apps/mobile`):

```bash
open -e .env
```

**What this does:** Opens `.env` in TextEdit so you can edit it.

Make sure it contains a line like this (production login page):

```env
IOS_WEB_APP_URL=https://tabup.co/auth/login
```

Save the file and close TextEdit. Leave Terminal open — you will use it again in the next steps.

---

## Step 2 — Install project dependencies

You already installed project dependencies. So this is not needed now. 

---

## Step 3 — Create the iOS project (first time only)

On Windows the `ios` folder is not included. On the Mac you create it once.

**Same Terminal.** Move into the mobile folder, then create the iOS project:

```bash
cd ~/Desktop/Projects/Tabup/apps/mobile
npx cap add ios
```

**What this does:** Creates the native iOS / Xcode project under `apps/mobile/ios`.

You only need this the **first** time. If `ios` already exists and you run this again, Capacitor may complain that iOS is already added — that is fine; skip to the next step.

---

## Step 4 — Sync the Capacitor iOS app

**Same Terminal.** You should already be in `apps/mobile` from Step 3. If you are, just run:

```bash
npx cap sync ios
```

If you are not sure which folder you are in, run this first, then sync:

```bash
cd ~/Desktop/Projects/Tabup/apps/mobile
npx cap sync ios
```

**What this does:** Copies the latest Capacitor config, plugins, and web shell files into the iOS project so Xcode has an up-to-date app.

You should run this again whenever you change mobile config, plugins, or the mobile `.env` URL.

---

## Step 5 — Open the app in Xcode

**Same Terminal.** Still in `apps/mobile`:

```bash
npx cap open ios
```

**What this does:** Opens the iOS project in Xcode.

If Xcode asks to install extra components the first time, allow that and wait until it finishes.

You can leave this Terminal window open in the background. The next two steps happen inside Xcode, not in Terminal.

---

## Step 6 — Add camera and photo permissions (first time only)

Apple requires a short explanation in the app’s settings file before the camera or photo library can be used. Do this once after the first open in Xcode.

**No Terminal needed for this step** — work in Xcode.

1. In Xcode’s left sidebar (Project Navigator), open:

   `App` → `App` → `Info.plist`
2. Hover over the top row labeled **Information Property List**. A **+** button appears — click it.
3. Add these **three** keys one by one. For each key, click **+**, search for the name below, select it, then type the value in the right-hand column:

| Key (search for this name) | Value to type |
| --- | --- |
| **Privacy - Camera Usage Description** | Tab Up needs the camera to capture receipts. |
| **Privacy - Photo Library Usage Description** | Tab Up needs photo access to attach receipt images. |
| **Privacy - Photo Library Additions Usage Description** | Tab Up needs permission to save receipt images to your photo library. |

Technical names (if you prefer raw keys):

- `NSCameraUsageDescription`
- `NSPhotoLibraryUsageDescription`
- `NSPhotoLibraryAddUsageDescription`

4. (Recommended) Restrict the app to portrait:

   Find **Supported interface orientations** (`UISupportedInterfaceOrientations`) and keep only **Portrait** (`UIInterfaceOrientationPortrait`).

Save with **File → Save** (or `Cmd + S`).

---

## Step 7 — Choose a simulator (or device) and run

**Still in Xcode** (no Terminal needed):

1. At the top of Xcode, next to the Run (▶) button, pick an iPhone simulator (for example **iPhone 16**) or a plugged-in physical iPhone.
2. Select the **App** target.
3. Press the **Run** button (▶), or press `Cmd + R`.

**What this does:** Builds the app and launches it. On a cold start it should load the website from `IOS_WEB_APP_URL` (for example the Tab Up login page), then hide the white splash screen.

---

## Commands you will reuse later

After the first setup, you usually only need to sync and reopen Xcode.

**Same Terminal is fine** (or open Terminal again if it was closed). Go to the mobile folder, then run both commands:

```bash
cd ~/Desktop/Projects/Tabup/apps/mobile
npx cap sync ios
npx cap open ios
```

**What this does:** Updates the Xcode project with the latest mobile changes, then opens Xcode again.

If you changed `apps/mobile/.env`, always run `npx cap sync ios` before opening or running the app so the new URL is picked up.

---

## Checklist (first-time Mac setup)

Use this to confirm nothing was skipped:

- [ ] Project is at `~/Desktop/Projects/Tabup`
- [ ] `apps/web` and `apps/backend` already have `.env` files
- [ ] Created `apps/mobile/.env` from `.env.example`
- [ ] Set `IOS_WEB_APP_URL` (usually `https://tabup.co/auth/login`)
- [ ] Fixed `package.json` package-manager version if Mac install failed (see below)
- [ ] Ran `npm install` from the project root
- [ ] Ran `npx cap add ios` (first time)
- [ ] Ran `npx cap sync ios`
- [ ] Ran `npx cap open ios`
- [ ] Added all **3** privacy keys in `Info.plist`
- [ ] Ran the app on a simulator or device

