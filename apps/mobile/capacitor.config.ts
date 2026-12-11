import type { CapacitorConfig } from '@capacitor/cli'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/** Cap CLI runs this file with apps/mobile as the working directory. */
const rootDir = process.cwd()

function loadEnvFile() {
  const envPath = resolve(rootDir, '.env')
  if (!existsSync(envPath)) return
  for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq <= 0) continue
    const key = trimmed.slice(0, eq).trim()
    let value = trimmed.slice(eq + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    if (process.env[key] === undefined) {
      process.env[key] = value
    }
  }
}

loadEnvFile()

/** Confirm this matches the App Store bundle id before creating the Xcode target. */
const APP_ID = 'com.receiptly.app'

/** Production start URL baked into store builds when IOS_WEB_APP_URL is unset.
 *  Use /auth/login so cold launch skips the marketing landing page. Signed-in
 *  sessions are sent into the app by that page. */
const PRODUCTION_WEB_APP_URL = 'https://tabup.co/auth/login'

const webAppUrl = (process.env.IOS_WEB_APP_URL || PRODUCTION_WEB_APP_URL).trim()
const allowCleartext = webAppUrl.startsWith('http://')

/**
 * Capacitor treats server.url as a string prefix for "this navigation belongs
 * in the app". With the prefix set to .../auth/login, a later move to
 * https://tabup.co/ does not match and iOS opens Safari. Allow the host so
 * every path on the site stays in the WebView. Other sites still open outside.
 */
function appHost(url: string): string | null {
  try {
    return new URL(url).hostname || null
  } catch {
    return null
  }
}

const navigationHost = appHost(webAppUrl)

if (webAppUrl.includes('localhost') && process.env.IOS_ALLOW_LOCALHOST !== '1') {
  console.warn(
    '[capacitor] server.url points at localhost. Do not ship that binary. Set IOS_ALLOW_LOCALHOST=1 to silence this warning for local testing only.',
  )
}

const config: CapacitorConfig = {
  appId: APP_ID,
  appName: 'Tab Up',
  webDir: 'src',
  server: {
    url: webAppUrl,
    cleartext: allowCleartext,
    ...(navigationHost ? { allowNavigation: [navigationHost] } : {}),
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: false,
      backgroundColor: '#ffffff',
      showSpinner: false,
      launchShowDuration: 0,
    },
    StatusBar: {
      // In @capacitor/status-bar, 'LIGHT' = dark text/icons for light backgrounds.
      style: 'LIGHT',
      backgroundColor: '#ffffff',
    },
    Keyboard: {
      resize: 'native',
      resizeOnFullScreen: true,
    },
  },
  ios: {
    contentInset: 'never',
    preferredContentMode: 'mobile',
  },
}

export default config
