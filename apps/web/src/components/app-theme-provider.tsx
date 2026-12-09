import { useEffect, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { onAuthStateChanged } from 'firebase/auth'
import { ThemeProvider } from '@/components/theme-provider'
import { ThemeAccountSync } from '@/components/theme-account-sync'
import {
  readAdminPreferences,
  subscribeAdminPreferences,
  type AdminThemeMode,
} from '@/lib/admin-preferences'
import { THEME_STORAGE_KEY } from '@/lib/appearance-settings'
import { auth } from '@/lib/firebase'

export { THEME_STORAGE_KEY }

/**
 * App-wide light/dark/system theme. Auth pages stay light so their local dark
 * backdrop chrome is not overridden by a saved preference. The marketing
 * homepage keeps its own scoped theme (WelcomeThemeShell), so the app theme is
 * pinned to light there. Admin uses its own light/dark preference via
 * forcedTheme while you are under /admin. Signed-in users sync theme with
 * Firestore user_settings via ThemeAccountSync.
 */
export function AppThemeProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const isAuth = pathname === '/auth' || pathname.startsWith('/auth/')
  const isWelcome = pathname === '/welcome' || pathname.startsWith('/welcome/')
  const isRoot = pathname === '/'
  const isAdmin = pathname === '/admin' || pathname.startsWith('/admin/')
  const [adminTheme, setAdminTheme] = useState<AdminThemeMode>(() => readAdminPreferences().theme)
  const [rootIsAnon, setRootIsAnon] = useState(false)

  useEffect(() => {
    if (!isAdmin) return
    setAdminTheme(readAdminPreferences().theme)
    return subscribeAdminPreferences((prefs) => setAdminTheme(prefs.theme))
  }, [isAdmin])

  useEffect(() => {
    if (!isRoot) {
      setRootIsAnon(false)
      return
    }
    return onAuthStateChanged(auth, (user) => {
      setRootIsAnon(!user)
    })
  }, [isRoot])

  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (!meta) return

    const syncMeta = () => {
      const dark = document.documentElement.classList.contains('dark')
      meta.content = dark ? '#0a0a0a' : '#ffffff'
    }

    syncMeta()
    const observer = new MutationObserver(syncMeta)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => observer.disconnect()
  }, [])

  const forceLight = isAuth || isWelcome || rootIsAnon

  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="light"
      enableSystem
      disableTransitionOnChange
      storageKey={THEME_STORAGE_KEY}
      forcedTheme={forceLight ? 'light' : isAdmin ? adminTheme : undefined}
    >
      <ThemeAccountSync />
      {children}
    </ThemeProvider>
  )
}
