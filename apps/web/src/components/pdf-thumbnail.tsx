
import { useEffect, useState } from "react"
import { FileText, Loader2 } from "lucide-react"
import { cn } from "@/lib/utils"

interface PdfThumbnailProps {
  url: string
  className?: string
  iconClassName?: string
}

async function renderPdfFirstPage(url: string): Promise<string | null> {
  try {
    // Match the working PdfViewer setup exactly: use the standard build with a
    // version-matched CDN worker. This avoids the hang caused by the legacy build
    // failing to initialize its worker.
    const pdfjs = await import("pdfjs-dist")

    pdfjs.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjs.version}/pdf.worker.min.js`

    const loadingTask = pdfjs.getDocument(url)
    const pdfDoc = await loadingTask.promise
    const page = await pdfDoc.getPage(1)

    const viewport = page.getViewport({ scale: 1 })
    const scale = 200 / viewport.width
    const scaledViewport = page.getViewport({ scale })

    const canvas = document.createElement("canvas")
    const context = canvas.getContext("2d")
    if (!context) {
      console.error("[v0] PdfThumbnail: failed to get 2d canvas context")
      return null
    }

    canvas.width = scaledViewport.width
    canvas.height = scaledViewport.height

    await page.render({ canvasContext: context, viewport: scaledViewport }).promise

    return canvas.toDataURL("image/png")
  } catch (err) {
    console.error("[v0] PdfThumbnail render error:", err)
    return null
  }
}

// Module-level cache so the same URL is never rendered twice
const thumbnailCache = new Map<string, string | "loading" | "error">()

export function PdfThumbnail({ url, className, iconClassName }: PdfThumbnailProps) {
  const [dataUrl, setDataUrl] = useState<string | null>(() => {
    const cached = thumbnailCache.get(url)
    return typeof cached === "string" && cached !== "loading" && cached !== "error"
      ? cached
      : null
  })
  const [loading, setLoading] = useState(!dataUrl)

  useEffect(() => {
    let cancelled = false
    const cached = thumbnailCache.get(url)

    if (typeof cached === "string" && cached !== "loading" && cached !== "error") {
      setDataUrl(cached)
      setLoading(false)
      return
    }

    if (cached === "loading") {
      // Poll until resolved
      const interval = setInterval(() => {
        const c = thumbnailCache.get(url)
        if (c && c !== "loading") {
          clearInterval(interval)
          if (!cancelled) {
            setDataUrl(c === "error" ? null : c)
            setLoading(false)
          }
        }
      }, 100)
      return () => {
        cancelled = true
        clearInterval(interval)
      }
    }

    thumbnailCache.set(url, "loading")
    setLoading(true)

    renderPdfFirstPage(url).then(result => {
      if (cancelled) return
      thumbnailCache.set(url, result ?? "error")
      setDataUrl(result)
      setLoading(false)
    })

    return () => {
      cancelled = true
    }
  }, [url])

  if (loading) {
    return (
      <div className={cn("flex items-center justify-center bg-muted", className)}>
        <Loader2 className={cn("animate-spin text-muted-foreground", iconClassName ?? "size-5")} />
      </div>
    )
  }

  if (dataUrl) {
    return (
      <img
        src={dataUrl}
        alt="PDF preview"
        className={cn("object-cover", className)}
        draggable={false}
      />
    )
  }

  // Fallback if rendering failed
  return (
    <div className={cn("flex items-center justify-center bg-muted", className)}>
      <FileText className={cn("text-muted-foreground", iconClassName ?? "size-5")} />
    </div>
  )
}
