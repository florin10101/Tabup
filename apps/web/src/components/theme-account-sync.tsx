import { useEffect, useRef } from 'react'
import { onAuthStateChanged } from 'firebase/auth'
import { useTheme } from 'next-themes'
import { auth } from '@/lib/firebase'
import {
  fetchAccountTheme,
  readLocalTheme,
  saveAccountTheme,
} from '@/lib/appearance-settings'

/**
 * Keeps next-themes in sync with Firestore user_settings.theme for the signed-in
 * account so Light/Dark/System follows the user across browsers.
 */
export function ThemeAccountSync() {
  const { setTheme } = useTheme()
  const syncedUidRef = useRef<string | null>(null)

  useEffect(() => {
    let cancelled = false
    let requestId = 0

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        syncedUidRef.current = null
        return
      }
      if (syncedUidRef.current === user.uid || cancelled) return

      const id = ++requestId
      try {
        const account = await fetchAccountTheme()
        if (cancelled || id !== requestId) return

        if (account?.theme) {
          setTheme(account.theme)
          syncedUidRef.current = user.uid
          return
        }

        // First time: push this browser's local choice (or default) to the account.
        const local = readLocalTheme() || 'light'
        await saveAccountTheme(local)
        if (cancelled || id !== requestId) return
        syncedUidRef.current = user.uid
      } catch (error) {
        console.error('Failed to sync appearance settings:', error)
      }
    })

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [setTheme])

  return null
}
