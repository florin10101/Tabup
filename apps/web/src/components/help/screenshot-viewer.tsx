import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NativeSlot } from '@/components/native/native-slot'

const MIN_SCALE = 1
const MAX_SCALE = 5

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max)

// Same fullscreen zoom/pan viewer the receipt page uses for receipt images.
export function ScreenshotViewer({
  src,
  alt,
  onClose,
}: {
  src: string
  alt: string
  onClose: () => void
}) {
  const [scale, setScale] = useState(1)
  const [position, setPosition] = useState({ x: 0, y: 0 })
  const initialPinchDistance = useRef<number | null>(null)
  const initialPinchScale = useRef(1)
  const lastTouch = useRef<{ x: number; y: number } | null>(null)
  const isPanning = useRef(false)
  const isMouseDragging = useRef(false)
  const lastMouse = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const panBy = (deltaX: number, deltaY: number) => {
    const maxPan = (scale - 1) * 150
    setPosition((prev) => ({
      x: clamp(prev.x + deltaX, -maxPan, maxPan),
      y: clamp(prev.y + deltaY, -maxPan, maxPan),
    }))
  }

  const resetZoom = () => {
    setScale(1)
    setPosition({ x: 0, y: 0 })
  }

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      const [a, b] = [e.touches[0], e.touches[1]]
      initialPinchDistance.current = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY)
      initialPinchScale.current = scale
      isPanning.current = false
    } else if (e.touches.length === 1 && scale > 1) {
      lastTouch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
      isPanning.current = true
    }
  }

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && initialPinchDistance.current !== null) {
      const [a, b] = [e.touches[0], e.touches[1]]
      const distance = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY)
      const next = clamp((distance / initialPinchDistance.current) * initialPinchScale.current, MIN_SCALE, MAX_SCALE)
      setScale(next)
      if (next <= 1.05) setPosition({ x: 0, y: 0 })
    } else if (e.touches.length === 1 && isPanning.current && lastTouch.current && scale > 1) {
      const deltaX = e.touches[0].clientX - lastTouch.current.x
      const deltaY = e.touches[0].clientY - lastTouch.current.y
      lastTouch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
      panBy(deltaX, deltaY)
    }
  }

  const handleTouchEnd = () => {
    initialPinchDistance.current = null
    lastTouch.current = null
    isPanning.current = false
  }

  const handleMouseDown = (e: React.MouseEvent) => {
    if (scale > 1) {
      isMouseDragging.current = true
      lastMouse.current = { x: e.clientX, y: e.clientY }
      e.preventDefault()
    }
  }

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isMouseDragging.current && lastMouse.current && scale > 1) {
      const deltaX = e.clientX - lastMouse.current.x
      const deltaY = e.clientY - lastMouse.current.y
      lastMouse.current = { x: e.clientX, y: e.clientY }
      panBy(deltaX, deltaY)
    }
  }

  const handleMouseUp = () => {
    isMouseDragging.current = false
    lastMouse.current = null
  }

  const handleWheel = (e: React.WheelEvent) => {
    if (!e.ctrlKey) return
    const next = clamp(scale + (e.deltaY > 0 ? -0.2 : 0.2), MIN_SCALE, MAX_SCALE)
    setScale(next)
    if (next <= 1) setPosition({ x: 0, y: 0 })
  }

  const zoomIn = () => setScale((prev) => Math.min(prev + 0.5, MAX_SCALE))

  const zoomOut = () => {
    const next = Math.max(scale - 0.5, MIN_SCALE)
    setScale(next)
    if (next <= 1) setPosition({ x: 0, y: 0 })
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      className="fixed inset-0 z-50 flex flex-col bg-background pt-[env(safe-area-inset-top)]"
    >
      <div className="flex items-center justify-end p-4">
        <NativeSlot id="viewer.close" group="viewer.header.trailing" label="Close" symbol="xmark" onPress={onClose}>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close fullscreen">
            <X className="size-4" />
          </Button>
        </NativeSlot>
      </div>

      <div
        className="flex flex-1 touch-none items-center justify-center overflow-hidden px-4 pb-8"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onWheel={handleWheel}
        style={{ cursor: scale > 1 ? 'grab' : 'default' }}
      >
        <img
          src={src}
          alt={alt}
          className="max-h-full max-w-full select-none rounded-lg border border-border object-contain"
          style={{
            transform: `scale(${scale}) translate(${position.x / scale}px, ${position.y / scale}px)`,
            transition:
              initialPinchDistance.current === null && !isPanning.current ? 'transform 0.2s ease-out' : 'none',
          }}
          draggable={false}
        />
      </div>

      <div className="absolute bottom-[calc(1rem+var(--safe-bottom))] left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/70 p-1.5 backdrop-blur-sm">
        <Button
          variant="ghost"
          size="icon"
          className="size-7 text-white hover:bg-white/20 hover:text-white"
          onClick={zoomOut}
          disabled={scale <= MIN_SCALE}
          aria-label="Zoom out"
        >
          <ZoomOut className="size-3.5" />
        </Button>
        <span className="min-w-[2.5rem] text-center text-xs font-medium text-white">{Math.round(scale * 100)}%</span>
        <Button
          variant="ghost"
          size="icon"
          className="size-7 text-white hover:bg-white/20 hover:text-white"
          onClick={zoomIn}
          disabled={scale >= MAX_SCALE}
          aria-label="Zoom in"
        >
          <ZoomIn className="size-3.5" />
        </Button>
        {scale > 1 && (
          <Button
            variant="ghost"
            size="icon"
            className="size-7 text-white hover:bg-white/20 hover:text-white"
            onClick={resetZoom}
            aria-label="Reset zoom"
          >
            <RotateCcw className="size-3.5" />
          </Button>
        )}
      </div>
    </div>,
    document.body,
  )
}
