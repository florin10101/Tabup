
import { useEffect, useRef, useState, useCallback } from "react"
import { X, Camera, Check, Zap, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { NativeSlot } from "@/components/native/native-slot"
interface CameraModalProps {
  open: boolean
  onClose: () => void
  onAdd: (files: File[]) => void
  /** When true, renders inline (no fixed overlay) instead of as a modal */
  inline?: boolean
}

export function CameraModal({ open, onClose, onAdd, inline = false }: CameraModalProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const streamRef = useRef<MediaStream | null>(null)

  const [captures, setCaptures] = useState<{ dataUrl: string; blob: Blob }[]>([])
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment")
  const [cameraReady, setCameraReady] = useState(false)
  const [cameraError, setCameraError] = useState<string | null>(null)
  const [flashEnabled, setFlashEnabled] = useState(false)

  const startCamera = useCallback(async (facing: "environment" | "user") => {
    // Stop any existing stream first
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop())
      streamRef.current = null
    }
    setCameraReady(false)
    setCameraError(null)

    try {
      const constraints: MediaStreamConstraints = {
        video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      }
      
      const stream = await navigator.mediaDevices.getUserMedia(constraints)
      streamRef.current = stream
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        videoRef.current.onloadedmetadata = () => {
          videoRef.current?.play()
          setCameraReady(true)
        }
      }
    } catch (err) {
      console.error("[v0] Camera error:", err)
      setCameraError("Camera access denied or unavailable.")
    }
  }, [])

  // Handle flash toggle
  useEffect(() => {
    if (!cameraReady || !streamRef.current) return
    
    const videoTrack = streamRef.current.getVideoTracks()[0]
    if (!videoTrack) return
    
    try {
      const capabilities = videoTrack.getCapabilities?.() as any
      // Check if torch/flash is supported
      if (capabilities?.torch || capabilities?.exposureMode) {
        const settings = { torch: flashEnabled } as any
        videoTrack.applyConstraints({ advanced: [settings] }).catch((err) => {
          console.error("[v0] Failed to apply torch constraint:", err)
        })
      }
    } catch (err) {
      console.error("[v0] Error toggling flash:", err)
    }
  }, [flashEnabled, cameraReady])

  // Start camera when modal opens
  useEffect(() => {
    if (open) {
      setCaptures([])
      startCamera(facingMode)
    } else {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop())
        streamRef.current = null
      }
      setCameraReady(false)
    }
  }, [open, startCamera, facingMode])

  // Always stop the stream when the component unmounts (e.g. switching tabs)
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop())
        streamRef.current = null
      }
    }
  }, [])

  const takePhoto = useCallback(() => {
    const video = videoRef.current
    const canvas = canvasRef.current
    if (!video || !canvas || !cameraReady) return

    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext("2d")
    if (!ctx) return

    // Mirror if front camera
    if (facingMode === "user") {
      ctx.save()
      ctx.scale(-1, 1)
      ctx.drawImage(video, -canvas.width, 0, canvas.width, canvas.height)
      ctx.restore()
    } else {
      ctx.drawImage(video, 0, 0)
    }

    const dataUrl = canvas.toDataURL("image/jpeg", 0.92)
    canvas.toBlob(
      blob => {
        if (!blob) return
        setCaptures(prev => [...prev, { dataUrl, blob }])
      },
      "image/jpeg",
      0.92
    )
  }, [cameraReady, facingMode])

  const removeCapture = useCallback((index: number) => {
    setCaptures(prev => prev.filter((_, i) => i !== index))
  }, [])

  const handleAdd = useCallback(() => {
    if (captures.length === 0) return
      const files = captures.map(
        (c, i) => new File([c.blob], `expense-${Date.now()}-${i}.jpg`, { type: "image/jpeg" })
      )
    onAdd(files)
    onClose()
  }, [captures, onAdd, onClose])

  const toggleFlash = useCallback(() => {
    setFlashEnabled((on) => !on)
  }, [])

  // Keyboard shortcut: Space/Enter to snap, Escape to close
  useEffect(() => {
    if (!open) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === " " || e.key === "Enter") { e.preventDefault(); takePhoto() }
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", handler)
    return () => window.removeEventListener("keydown", handler)
  }, [open, takePhoto, onClose])

  if (!open) return null

  return (
    <div
      className={inline ? "flex flex-col w-full h-full rounded-none overflow-hidden bg-black" : "fixed inset-0 z-50 flex flex-col bg-black"}
      role="dialog"
      aria-modal={!inline}
      aria-label="Camera"
    >
      {/* Header */}
      <div className="relative z-10 flex shrink-0 items-center justify-between px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-2">
        <span className="text-white text-sm font-medium">
          {captures.length > 0 ? `${captures.length} photo${captures.length !== 1 ? "s" : ""}` : ""}
        </span>
        <NativeSlot id="camera.close" group="camera.header.trailing" label="Close camera" symbol="xmark" onPress={onClose}>
          <Button
            variant="ghost"
            size="icon"
            className="text-white hover:bg-white/20 hover:text-white rounded-full"
            onClick={onClose}
            aria-label="Close camera"
          >
            <X className="size-5" />
          </Button>
        </NativeSlot>
      </div>

      {/* Viewfinder */}
      <div className="relative flex-1 overflow-hidden bg-black min-h-0 mx-2 rounded-2xl">

        {cameraError ? (
          <div className="flex flex-col items-center justify-center h-full gap-3 px-8 text-center">
            <Camera className="size-12 text-white/40" />
            <p className="text-white/70 text-sm">{cameraError}</p>
          </div>
        ) : (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="w-full h-full object-cover"
            style={{ transform: facingMode === "user" ? "scaleX(-1)" : "none" }}
          />
        )}


      </div>

      {/* Hidden canvas for capture */}
      <canvas ref={canvasRef} className="hidden" />

      {/* Bottom controls */}
      <div className="shrink-0 px-6 pt-4 pr-6 flex flex-col gap-4 relative z-10 bg-black" style={{ paddingBottom: 'calc(1.5rem + var(--safe-bottom))' }}>
        {/* Thumbnail strip */}
        {captures.length > 0 && (
          <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
            {captures.map((c, i) => (
              <div key={i} className="relative shrink-0 size-16 rounded-lg overflow-hidden border-2 border-white/30">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={c.dataUrl} alt={`Photo ${i + 1}`} className="w-full h-full object-cover" />
                <button
                  className="absolute top-0.5 right-0.5 flex items-center justify-center size-5 rounded-full bg-black/60"
                  onClick={() => removeCapture(i)}
                  aria-label={`Remove photo ${i + 1}`}
                >
                  <Trash2 className="size-3 text-white" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Shutter row */}
        <div className="relative flex items-center justify-center">
          {/* Flash toggle button */}
          <div className="absolute left-0">
            <NativeSlot
              id="camera.flash"
              group="camera.controls.leading"
              label={`Flash ${flashEnabled ? "on" : "off"}`}
              symbol={flashEnabled ? "bolt.fill" : "bolt.slash.fill"}
              selected={flashEnabled}
              onPress={toggleFlash}
            >
              <button
                className={`flex items-center justify-center rounded-full active:scale-95 transition-transform ${
                  flashEnabled ? "bg-yellow-400 text-black" : "bg-white/20 text-white"
                }`}
                style={{ width: "48px", height: "48px" }}
                onClick={toggleFlash}
                aria-label={`Flash ${flashEnabled ? "on" : "off"}`}
              >
                <Zap className="size-5" />
              </button>
            </NativeSlot>
          </div>

          {/* Shutter button (centered) */}
          <NativeSlot
            id="camera.shutter"
            group="camera.controls.center"
            label="Take photo"
            symbol="circle.fill"
            prominent
            disabled={!cameraReady}
            onPress={takePhoto}
          >
            <button
              className="flex items-center justify-center rounded-full border-4 border-white active:scale-95 transition-transform disabled:opacity-40"
              style={{ width: "64px", height: "64px" }}
              onClick={takePhoto}
              disabled={!cameraReady}
              aria-label="Take photo"
            >
              <div className="rounded-full bg-white" style={{ width: "50px", height: "50px" }} />
            </button>
          </NativeSlot>

          {/* Add / done button (placeholder when no captures) */}
          <div className="absolute right-0">
            {captures.length > 0 ? (
              <NativeSlot
                id="camera.done"
                group="camera.controls.trailing"
                label={`Add ${captures.length} photo${captures.length !== 1 ? "s" : ""}`}
                symbol="checkmark"
                prominent
                onPress={handleAdd}
              >
                <button
                  className="flex items-center justify-center rounded-full bg-white active:scale-95 transition-transform"
                  style={{ width: "48px", height: "48px" }}
                  onClick={handleAdd}
                  aria-label={`Add ${captures.length} photo${captures.length !== 1 ? "s" : ""}`}
                >
                  <Check className="size-5 text-black" />
                </button>
              </NativeSlot>
            ) : (
              <div className="w-14" />
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
