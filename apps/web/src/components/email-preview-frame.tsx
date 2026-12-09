import { useCallback, useEffect, useRef, useState } from "react"

interface EmailPreviewFrameProps {
  html: string
  className?: string
}

// Renders forwarded-email HTML in a sandboxed iframe at its natural size,
// then measures the actual rendered content and scales the whole frame
// down (like a browser zoom) to fit the available width. This preserves
// fixed-width email layouts (tables, etc.) instead of clipping content or
// forcing an unreliable CSS reflow that breaks table-based designs.
export function EmailPreviewFrame({ html, className }: EmailPreviewFrameProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const [contentSize, setContentSize] = useState<{ width: number; height: number } | null>(null)
  const [containerWidth, setContainerWidth] = useState(0)

  const measureContent = useCallback(() => {
    const doc = iframeRef.current?.contentDocument
    if (!doc?.documentElement) return
    setContentSize({
      width: doc.documentElement.scrollWidth,
      height: doc.documentElement.scrollHeight,
    })
  }, [])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const updateWidth = () => setContainerWidth(container.clientWidth)
    updateWidth()
    const observer = new ResizeObserver(updateWidth)
    observer.observe(container)
    return () => observer.disconnect()
  }, [])

  const scale =
    contentSize && contentSize.width > 0 && containerWidth > 0
      ? Math.min(containerWidth / contentSize.width, 1)
      : 1

  return (
    <div
      ref={containerRef}
      className={className}
      style={{ overflow: "auto", display: "flex", justifyContent: "center" }}
    >
      <div
        style={{
          width: contentSize ? contentSize.width * scale : "100%",
          height: contentSize ? contentSize.height * scale : "100%",
          flexShrink: 0,
        }}
      >
        <iframe
          ref={iframeRef}
          srcDoc={html}
          title="Forwarded email"
          sandbox="allow-same-origin"
          onLoad={measureContent}
          style={{
            width: contentSize ? contentSize.width : "100%",
            height: contentSize ? contentSize.height : "100%",
            transform: `scale(${scale})`,
            transformOrigin: "top left",
            border: 0,
            background: "white",
            display: "block",
          }}
        />
      </div>
    </div>
  )
}
