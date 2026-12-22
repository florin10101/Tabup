import { useEffect } from 'react'
import { useKeyboardOpen } from '@/hooks/use-keyboard-open'

// Flags <html> while the on-screen keyboard is open so --safe-bottom can drop to 0.
export function KeyboardInsetSync() {
  const isKeyboardOpen = useKeyboardOpen()

  useEffect(() => {
    const root = document.documentElement
    if (isKeyboardOpen) root.setAttribute('data-keyboard-open', 'true')
    else root.removeAttribute('data-keyboard-open')
    return () => root.removeAttribute('data-keyboard-open')
  }, [isKeyboardOpen])

  return null
}
