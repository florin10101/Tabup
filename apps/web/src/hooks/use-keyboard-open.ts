import * as React from 'react'

// Detects whether the on-screen (virtual) keyboard is open by comparing the
// visual viewport height against the layout viewport height. When a mobile
// keyboard appears, the visual viewport shrinks while window.innerHeight stays
// the same.
export function useKeyboardOpen(threshold = 120) {
  const [isKeyboardOpen, setIsKeyboardOpen] = React.useState(false)

  React.useEffect(() => {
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
