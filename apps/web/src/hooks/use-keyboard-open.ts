import * as React from 'react'

// Detects whether the on-screen (virtual) keyboard is open by comparing
// visualViewport.height against window.innerHeight.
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
