# Tab Up iOS App Setup

This guide explains how to build and deploy Tab Up as a native iOS app using Capacitor.

## Prerequisites

1. **Mac computer** with macOS 12 or later
2. **Xcode 14+** installed from the Mac App Store
3. **Apple Developer Account** ($99/year) for App Store distribution
4. **Node.js 18+** and npm installed

## Initial Setup (One-time)

### 1. Clone and Install Dependencies

```bash
git clone <your-repo-url>
cd tabup
npm install
```

### 2. Add iOS Platform

```bash
npx cap add ios
```

This creates the `ios/` folder with the native Xcode project.

### 3. Generate App Icons

You'll need app icons in various sizes. Create a 1024x1024 PNG icon and use a tool like:
- [App Icon Generator](https://appicon.co/)
- [Icon Kitchen](https://icon.kitchen/)

Place the generated icons in `ios/App/App/Assets.xcassets/AppIcon.appiconset/`

## Building the iOS App

### 1. Build and Sync

```bash
npm run mobile:ios
```

This will:
- Build Next.js with static export
- Sync the build to the iOS project
- Open Xcode

### 2. Configure Xcode

1. Open `ios/App/App.xcworkspace` in Xcode
2. Select the "App" target
3. Under "Signing & Capabilities":
   - Select your Team (Apple Developer account)
   - Update the Bundle Identifier if needed (must be unique)
4. Select a simulator or connected device
5. Click the Play button to build and run

## Testing

### Simulator Testing
- Select any iOS Simulator in Xcode and click Run
- Test all features: login, receipt upload, camera, groups

### Device Testing
1. Connect your iPhone via USB
2. Trust your computer on the device
3. Select your device in Xcode
4. Click Run

## App Store Submission

### 1. Create App in App Store Connect

1. Go to [App Store Connect](https://appstoreconnect.apple.com/)
2. Click "My Apps" → "+" → "New App"
3. Fill in:
   - Platform: iOS
   - Name: Tab Up
   - Primary Language: English
   - Bundle ID: com.receiptly.app
   - SKU: tabup-ios-001

### 2. Prepare App Metadata

- Screenshots (required sizes: 6.7", 6.5", 5.5" iPhones)
- App description
- Keywords
- Privacy Policy URL
- Support URL

### 3. Archive and Upload

1. In Xcode, select "Any iOS Device" as the target
2. Go to Product → Archive
3. Once complete, click "Distribute App"
4. Select "App Store Connect" → "Upload"
5. Follow the prompts

### 4. Submit for Review

1. In App Store Connect, go to your app
2. Add the uploaded build
3. Complete all required fields
4. Click "Submit for Review"

Review typically takes 24-48 hours.

## Updating the App

After making code changes:

```bash
npm run mobile:build  # Build and sync
npx cap open ios      # Open Xcode
```

Then archive and upload a new version.

## Environment Variables

The iOS app uses your production API. Make sure your Vercel deployment has all required environment variables:
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `BLOB_READ_WRITE_TOKEN`

## Troubleshooting

### "No signing certificate" error
- Open Xcode Preferences → Accounts → Add your Apple ID
- Download certificates

### API calls failing
- Ensure your production URL is accessible
- Check that CORS is configured for your domain

### White screen on launch
- Check that the build completed successfully
- Verify `out/` directory exists with built files

### Camera not working
- iOS requires camera permissions in Info.plist (already configured)
- Test on a real device, not simulator

## Native Features Available

With Capacitor, you can enhance the app with:
- **Camera**: Native camera for receipt scanning
- **Push Notifications**: Receipt reminders
- **Haptic Feedback**: Better touch response
- **Biometric Auth**: Face ID / Touch ID

See [Capacitor Plugins](https://capacitorjs.com/docs/plugins) for more.
