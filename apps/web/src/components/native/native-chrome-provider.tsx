import { useEffect, type ReactNode } from 'react'
import { isNativeIOS, subscribeToNative } from '@/lib/native/bridge'

/**
 * Mounted once above the app. Marks the document as running inside the
 * native shell and mirrors native chrome heights into CSS variables, so page
 * layouts can reserve space with `var(--native-inset-top, 0px)` instead of
 * depending on DOM geometry reported back over the bridge.
 *
 * On iOS only groups listed in `NATIVE_CHROME_GROUPS` are drawn by the native
 * chrome plugin. The matching HTML controls stay mounted and inert.
 */
export function NativeChromeProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    if (!isNativeIOS()) return
    const root = document.documentElement
    root.dataset.native = 'ios'
    const unsubscribe = subscribeToNative(({ top, bottom }) => {
      root.style.setProperty('--native-inset-top', `${top}px`)
      root.style.setProperty('--native-inset-bottom', `${bottom}px`)
    })
    return () => {
      unsubscribe()
      delete root.dataset.native
      root.style.removeProperty('--native-inset-top')
      root.style.removeProperty('--native-inset-bottom')
    }
  }, [])

  return children
}
