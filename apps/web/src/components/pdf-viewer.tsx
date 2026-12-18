
import { useState, useEffect, useRef, useCallback } from "react"
import { ZoomIn, ZoomOut, RotateCcw, Loader2, Download } from "lucide-react"
import { NativeSlot, NativeSlotGroup } from "@/components/native/native-slot"
import { Button } from "@/components/ui/button"
import type { ReactNode } from "react"

function ZoomSlot({
  id,
  group,
  order,
  label,
  symbol,
  disabled,
  onPress,
  children,
}: {
  id: string
  group?: string
  order: number
  label: string
  symbol: string
  disabled?: boolean
  onPress: () => void
  children: ReactNode
}) {
  if (!group) return children
  return (
    <NativeSlot
      id={`${group}.${id}`}
      group={group}
      order={order}
      label={label}
      symbol={symbol}
      disabled={disabled}
      outline={false}
      onPress={onPress}
    >
      {children}
    </NativeSlot>
  )
}

interface PdfViewerProps {
  pdfUrl: string
  className?: string
  // Zoom controls - optional, if not provided, uses internal state
  zoomScale?: number
  onZoomChange?: (scale: number) => void
  // Show controls
  showControls?: boolean
  // Full height mode (for detail page)
  fullHeight?: boolean
  downloadFileName?: string
  /** When set, the zoom and download buttons are published as native slots. */
  slotGroup?: string
}

export function PdfViewer({
  pdfUrl,
  className = "",
  zoomScale: externalZoomScale,
  onZoomChange,
  showControls = true,
  fullHeight = false,
  downloadFileName = "receipt.pdf",
  slotGroup,
}: PdfViewerProps) {
  const [totalPages, setTotalPages] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [pageCanvases, setPageCanvases] = useState<Map<number, string>>(new Map())
  
  // Internal zoom state (used when external controls not provided)
  const [internalZoomScale, setInternalZoomScale] = useState(1)
  
  // Use external or internal zoom state
  const zoomScale = externalZoomScale ?? internalZoomScale
  const setZoomScale = onZoomChange ?? setInternalZoomScale
  
  const containerRef = useRef<HTMLDivElement>(null)
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const pdfDocRef = useRef<unknown>(null)

  // Load PDF document and render all pages
  useEffect(() => {
    let cancelled = false
    
    const loadPdf = async () => {
      setIsLoading(true)
      setError(null)
      setPageCanvases(new Map())
      
      try {
        // Dynamically import pdfjs-dist to avoid SSR issues
        const pdfjs = await import("pdfjs-dist")
        
        // Use cdnjs for pdfjs-dist v3.x which uses .js extension
        pdfjs.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjs.version}/pdf.worker.min.js`
        
        // Load the PDF document
        const loadingTask = pdfjs.getDocument(pdfUrl)
        const pdfDoc = await loadingTask.promise
        
        if (cancelled) return
        
        pdfDocRef.current = pdfDoc
        setTotalPages(pdfDoc.numPages)
        
        // Render all pages
        const container = containerRef.current
        const containerWidth = container?.clientWidth || 800
        
        for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
          if (cancelled) return
          
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const page = await (pdfDoc as any).getPage(pageNum)
          
          // Calculate scale to fit container width while maintaining aspect ratio
          const viewport = page.getViewport({ scale: 1 })
          const scale = Math.min((containerWidth - 32) / viewport.width, 2) // Max 2x scale, account for padding
          const scaledViewport = page.getViewport({ scale })
          
          // Create a canvas for this page
          const canvas = document.createElement("canvas")
          const context = canvas.getContext("2d")
          
          if (!context) continue
          
          canvas.width = scaledViewport.width
          canvas.height = scaledViewport.height
          
          // Render the page
          await page.render({
            canvasContext: context,
            viewport: scaledViewport,
          }).promise
          
          // Store the rendered page as a data URL
          const dataUrl = canvas.toDataURL("image/png")
          
          if (!cancelled) {
            setPageCanvases(prev => new Map(prev).set(pageNum, dataUrl))
          }
        }
      } catch (err) {
        if (cancelled) return
        setError("Failed to load PDF")
      } finally {
        if (!cancelled) {
          setIsLoading(false)
        }
      }
    }
    
    loadPdf()
    
    return () => {
      cancelled = true
    }
  }, [pdfUrl])
  
  // Zoom controls
  const handleZoomIn = useCallback(() => {
    setZoomScale(Math.min(zoomScale + 0.5, 5))
  }, [zoomScale, setZoomScale])
  
  const handleZoomOut = useCallback(() => {
    const newScale = Math.max(zoomScale - 0.5, 1)
    setZoomScale(newScale)
  }, [zoomScale, setZoomScale])
  
  const handleResetZoom = useCallback(() => {
    setZoomScale(1)
  }, [setZoomScale])

  // Handle wheel events for pinch-to-zoom (Ctrl+scroll / trackpad pinch)
  const handleWheel = useCallback((e: React.WheelEvent) => {
    // Only zoom on pinch gesture (Ctrl+scroll / trackpad pinch)
    if (!e.ctrlKey) return
    
    e.preventDefault()
    const delta = e.deltaY > 0 ? -0.2 : 0.2
    const newScale = Math.min(Math.max(zoomScale + delta, 1), 5)
    setZoomScale(newScale)
  }, [zoomScale, setZoomScale])

  // Touch pinch-to-zoom state
  const lastTouchDistance = useRef<number | null>(null)

  // Handle touch events for mobile pinch-to-zoom
  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX
      const dy = e.touches[0].clientY - e.touches[1].clientY
      lastTouchDistance.current = Math.sqrt(dx * dx + dy * dy)
    }
  }, [])

  const handleTouchMove = useCallback((e: React.TouchEvent) => {
    if (e.touches.length === 2 && lastTouchDistance.current !== null) {
      e.preventDefault()
      const dx = e.touches[0].clientX - e.touches[1].clientX
      const dy = e.touches[0].clientY - e.touches[1].clientY
      const distance = Math.sqrt(dx * dx + dy * dy)
      
      const scaleDelta = (distance - lastTouchDistance.current) / 100
      const newScale = Math.min(Math.max(zoomScale + scaleDelta, 1), 5)
      setZoomScale(newScale)
      
      lastTouchDistance.current = distance
    }
  }, [zoomScale, setZoomScale])

  const handleTouchEnd = useCallback(() => {
    lastTouchDistance.current = null
  }, [])

  if (error) {
    return (
      <div className={`flex items-center justify-center p-8 text-muted-foreground ${className}`}>
        <p>{error}</p>
      </div>
    )
  }

  return (
    <div 
      ref={containerRef}
      className={`relative flex flex-col min-h-0 ${className}`} 
      style={fullHeight ? { height: "100%" } : undefined}
      onWheel={handleWheel}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      {/* Scrollable PDF Content */}
      <div 
        ref={scrollContainerRef}
        className="flex-1 min-h-0 overflow-auto bg-muted/20"
      >
        <div 
          className="flex flex-col items-center gap-4 p-4"
          style={{
            transform: `scale(${zoomScale})`,
            transformOrigin: "top center",
            transition: "transform 0.2s ease-out",
          }}
        >
          {isLoading && pageCanvases.size === 0 && (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="size-8 animate-spin text-muted-foreground" />
            </div>
          )}
          
          {/* Render all pages */}
          {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => {
            const pageImage = pageCanvases.get(pageNum)
            return (
              <div key={pageNum} className="relative w-full flex justify-center">
                {pageImage ? (
                  <img
                    src={pageImage}
                    alt={`Page ${pageNum} of ${totalPages}`}
                    className="max-w-full shadow-md border border-border/50 rounded bg-white"
                    draggable={false}
                  />
                ) : (
                  <div className="flex items-center justify-center w-full h-64 bg-muted/30 rounded">
                    <Loader2 className="size-6 animate-spin text-muted-foreground" />
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
      
      {/* Controls - floating pill at bottom */}
      {showControls && totalPages > 0 && (
        <NativeSlotGroup
          id={slotGroup ?? "pdf.controls"}
          group={slotGroup}
          className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-2 rounded-full bg-black/70 backdrop-blur-sm px-1.5 py-1.5"
        >
          {/* Page count */}
          {totalPages > 1 && (
            <>
              <span className="text-xs font-medium text-white px-2 whitespace-nowrap">
                {totalPages} pages
              </span>
              <div className="w-px h-3.5 bg-white/30" />
            </>
          )}
          
          {/* Zoom controls */}
          <div className="flex items-center gap-0.5">
            <ZoomSlot id="zoomOut" group={slotGroup} order={0} label="Zoom out" symbol="minus.magnifyingglass" disabled={zoomScale <= 1} onPress={handleZoomOut}>
              <Button
                variant="ghost"
                size="icon"
                className="size-7 text-white hover:bg-white/20 hover:text-white"
                onClick={handleZoomOut}
                disabled={zoomScale <= 1}
                aria-label="Zoom out"
              >
                <ZoomOut className="size-3.5" />
              </Button>
            </ZoomSlot>
            <span className="min-w-[2.5rem] text-center text-xs font-medium text-white">
              {Math.round(zoomScale * 100)}%
            </span>
            <ZoomSlot id="zoomIn" group={slotGroup} order={1} label="Zoom in" symbol="plus.magnifyingglass" disabled={zoomScale >= 5} onPress={handleZoomIn}>
              <Button
                variant="ghost"
                size="icon"
                className="size-7 text-white hover:bg-white/20 hover:text-white"
                onClick={handleZoomIn}
                disabled={zoomScale >= 5}
                aria-label="Zoom in"
              >
                <ZoomIn className="size-3.5" />
              </Button>
            </ZoomSlot>
            {zoomScale > 1 && (
              <ZoomSlot id="zoomReset" group={slotGroup} order={2} label="Reset zoom" symbol="arrow.counterclockwise" onPress={handleResetZoom}>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7 text-white hover:bg-white/20 hover:text-white"
                  onClick={handleResetZoom}
                  aria-label="Reset zoom"
                >
                  <RotateCcw className="size-3.5" />
                </Button>
              </ZoomSlot>
            )}
            <ZoomSlot
              id="download"
              group={slotGroup}
              order={3}
              label="Download PDF"
              symbol="arrow.down.circle"
              onPress={() => {
                const link = document.createElement("a")
                link.href = pdfUrl
                link.download = downloadFileName
                link.click()
              }}
            >
              <Button
                asChild
                variant="ghost"
                size="icon"
                className="size-7 text-white hover:bg-white/20 hover:text-white"
              >
                <a href={pdfUrl} download={downloadFileName} aria-label="Download PDF" title="Download PDF">
                  <Download className="size-3.5" />
                </a>
              </Button>
            </ZoomSlot>
          </div>
        </NativeSlotGroup>
      )}
    </div>
  )
}
