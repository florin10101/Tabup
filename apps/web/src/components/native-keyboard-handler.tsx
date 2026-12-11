import { useEffect } from 'react'
import { Capacitor, type PluginListenerHandle } from '@capacitor/core'
import { Keyboard } from '@capacitor/keyboard'

/**
 * Native-only (Capacitor iOS/Android) keyboard helper.
 * Ensures the currently focused input is scrolled into view once the native
 * keyboard finishes animating in. No-op on the web app.
 */
export function NativeKeyboardHandler() {
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return

    let active = true
    let handle: PluginListenerHandle | null = null

    Keyboard.addListener('keyboardDidShow', () => {
      const el = document.activeElement
      if (
        el instanceof HTMLElement &&
        (el.tagName === 'INPUT' ||
          el.tagName === 'TEXTAREA' ||
          el.tagName === 'SELECT' ||
          el.isContentEditable)
      ) {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      }
    }).then((registered) => {
      if (!active) {
        void registered.remove()
        return
      }
      handle = registered
    })

    return () => {
      active = false
      void handle?.remove()
    }
  }, [])

  return null
}
