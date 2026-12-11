import * as React from 'react'
import { Capacitor, type PluginListenerHandle } from '@capacitor/core'
import { Keyboard } from '@capacitor/keyboard'

// Detects whether the on-screen (virtual) keyboard is open.
// - On native Capacitor apps (where Keyboard.resize = 'native' resizes the
//   WebView frame itself, keeping window.innerHeight === visualViewport.height),
//   listens to native @capacitor/keyboard show/hide events.
// - On the web app, compares visualViewport.height against window.innerHeight.
export function useKeyboardOpen(threshold = 120) {
  const [isKeyboardOpen, setIsKeyboardOpen] = React.useState(false)

  React.useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      let active = true
      const handles: PluginListenerHandle[] = []

      const onShow = () => {
        if (active) setIsKeyboardOpen(true)
      }
      const onHide = () => {
        if (active) setIsKeyboardOpen(false)
      }

      Promise.all([
        Keyboard.addListener('keyboardWillShow', onShow),
        Keyboard.addListener('keyboardDidShow', onShow),
        Keyboard.addListener('keyboardWillHide', onHide),
        Keyboard.addListener('keyboardDidHide', onHide),
      ]).then((registered) => {
        if (!active) {
          registered.forEach((h) => void h.remove())
          return
        }
        handles.push(...registered)
      })

      return () => {
        active = false
        handles.forEach((h) => void h.remove())
      }
    }

    const vv = window.visualViewport
    if (!vv) return

    const onResize = () => {
      const diff = window.innerHeight - vv.height
      setIsKeyboardOpen(diff > threshold)
    }

    onResize()
    vv.addEventListener('resize', onResize)
    return () => vv.removeEventListener('resize', onResize)
  }, [threshold])

  return isKeyboardOpen
}
