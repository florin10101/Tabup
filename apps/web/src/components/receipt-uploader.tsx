
import { useCallback, useState, useEffect } from "react"
import { Upload, X, ImageIcon, Loader2, FileText } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { PdfThumbnail } from "@/components/pdf-thumbnail"
import {
  ACCEPTED_FILE_TYPES,
  ACCEPTED_IMAGE_TYPES,
  MAX_FILE_SIZE_MB,
  MAX_FILE_SIZE_BYTES,
} from "@/lib/receipt-schema"

// Declare heic2any on window for TypeScript
declare global {
  interface Window {
    heic2any?: (options: {
      blob: Blob
      toType: string
      quality?: number
    }) => Promise<Blob | Blob[]>
  }
}

interface ReceiptUploaderProps {
  onImageSelect: (imageData: string, mediaType: string, file?: File) => void
  isProcessing: boolean
  disabled?: boolean
}

export function ReceiptUploader({
  onImageSelect,
  isProcessing,
  disabled = false,
}: ReceiptUploaderProps) {
  const [preview, setPreview] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [selectedFile, setSelectedFile] = useState<{
    data: string
    mediaType: string
    file: File
  } | null>(null)
  const [isConverting, setIsConverting] = useState(false)
  const [isPdf, setIsPdf] = useState(false)
  const [heicLoaded, setHeicLoaded] = useState(false)

  // Load heic2any script from CDN on mount
  useEffect(() => {
    if (typeof window !== "undefined" && !window.heic2any) {
      const script = document.createElement("script")
      script.src = "https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js"
      script.async = true
      script.onload = () => setHeicLoaded(true)
      document.body.appendChild(script)
      return () => {
        document.body.removeChild(script)
      }
    } else if (window.heic2any) {
      setHeicLoaded(true)
    }
  }, [])

  const validateFile = (file: File): string | null => {
    // Check for PDF by extension as fallback (some browsers report wrong MIME type)
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
    const isValidType = ACCEPTED_FILE_TYPES.includes(file.type) || isPdf
    
    if (!isValidType) {
      return `Invalid file type. Please upload: JPEG, PNG, WEBP, HEIC, GIF, or PDF`
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      return `File too large. Maximum size is ${MAX_FILE_SIZE_MB}MB`
    }
    return null
  }

  const processFile = useCallback(async (file: File) => {
    const validationError = validateFile(file)
    if (validationError) {
      setError(validationError)
      return
    }

    setError(null)
    
    // Check if it's a PDF
    const filePdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")
    setIsPdf(filePdf)
    
    // Check if HEIC conversion is needed
    const isHeic = file.type === "image/heic" || 
                   file.type === "image/heif" || 
                   file.name.toLowerCase().endsWith(".heic") ||
                   file.name.toLowerCase().endsWith(".heif")
    let processedFile = file
    let finalMediaType = file.type
    
    if (isHeic) {
      setIsConverting(true)
      try {
        // Wait for heic2any to load if not ready
        if (!window.heic2any) {
          // Wait up to 5 seconds for the script to load
          let attempts = 0
          while (!window.heic2any && attempts < 50) {
            await new Promise(resolve => setTimeout(resolve, 100))
            attempts++
          }
          if (!window.heic2any) {
            throw new Error("HEIC converter failed to load. Please refresh the page and try again.")
          }
        }
        
        console.log("[v0] Converting HEIC file:", file.name, "size:", file.size)
        
        // Convert HEIC to JPEG using the CDN-loaded library
        const convertedBlob = await window.heic2any({
          blob: file,
          toType: "image/jpeg",
          quality: 0.9,
        })
        // heic2any can return an array for multi-image HEIC files
        const blob = Array.isArray(convertedBlob) ? convertedBlob[0] : convertedBlob
        
        if (!blob || blob.size === 0) {
          throw new Error("HEIC conversion produced empty result")
        }
        
        console.log("[v0] HEIC conversion successful, new size:", blob.size)
        
        processedFile = new File([blob], file.name.replace(/\.heic$/i, ".jpg").replace(/\.heif$/i, ".jpg"), {
          type: "image/jpeg",
        })
        finalMediaType = "image/jpeg"
      } catch (conversionError) {
        console.error("[v0] HEIC conversion error:", conversionError)
        const errorMsg = conversionError instanceof Error ? conversionError.message : "Unknown error"
        setError(`Failed to convert HEIC image: ${errorMsg}. Try converting to JPEG first.`)
        setIsConverting(false)
        return
      }
      setIsConverting(false)
    }
    
    // Validate processed file
    if (!processedFile || processedFile.size === 0) {
      setError("File appears to be empty or corrupted. Please try a different file.")
      return
    }

    // Create preview URL
    const previewUrl = URL.createObjectURL(processedFile)
    setPreview(previewUrl)

    // Read file as base64 with better error handling
    const reader = new FileReader()
    reader.onload = () => {
      const base64DataUrl = reader.result as string
      // Validate the result
      if (!base64DataUrl || !base64DataUrl.startsWith('data:')) {
        console.error("[v0] FileReader produced invalid data URL")
        setError("Failed to process file. Please try a different file.")
        return
      }
      // Keep the full data URL - the AI SDK expects this format
      setSelectedFile({
        data: base64DataUrl,
        mediaType: finalMediaType,
        file: processedFile,
      })
    }
    reader.onerror = () => {
      const errorMsg = reader.error?.message || "Unknown error"
      console.error("[v0] FileReader error:", reader.error)
      setError(`Failed to read file: ${errorMsg}. Please try again.`)
    }
    reader.onabort = () => {
      setError("File reading was cancelled. Please try again.")
    }
    
    try {
      reader.readAsDataURL(processedFile)
    } catch (readError) {
      console.error("[v0] readAsDataURL threw:", readError)
      const errorMsg = readError instanceof Error ? readError.message : "Unknown error"
      setError(`Failed to read file: ${errorMsg}. Please try a different file.`)
    }
  }, [])

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault()
      setIsDragging(false)

      const file = e.dataTransfer.files[0]
      if (file) {
        processFile(file)
      }
    },
    [processFile]
  )

  const handleDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setIsDragging(true)
  }, [])

  const handleDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setIsDragging(false)
  }, [])

  const handleFileInput = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0]
      if (file) {
        processFile(file)
      }
    },
    [processFile]
  )

  const handleClear = useCallback(() => {
    if (preview) {
      URL.revokeObjectURL(preview)
    }
    setPreview(null)
    setSelectedFile(null)
    setError(null)
    setIsPdf(false)
  }, [preview])

  const handleSubmit = useCallback(() => {
    if (selectedFile) {
      onImageSelect(selectedFile.data, selectedFile.mediaType, selectedFile.file)
    }
  }, [selectedFile, onImageSelect])

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {isConverting ? (
        <div className="flex flex-col items-center justify-center gap-4 rounded-lg border-2 border-dashed p-8">
          <div className="flex size-16 items-center justify-center rounded-full bg-muted">
            <Loader2 className="size-8 animate-spin text-muted-foreground" />
          </div>
          <div className="text-center">
            <p className="font-medium">Converting HEIC image...</p>
            <p className="mt-1 text-sm text-muted-foreground">
              This may take a few seconds
            </p>
          </div>
        </div>
      ) : !preview ? (
        <div
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          className={`
            relative flex flex-col items-center justify-center gap-4 rounded-lg border-2 border-dashed p-8 transition-colors
            ${isDragging ? "border-primary bg-primary/5" : "border-muted-foreground/25 hover:border-primary/50"}
            ${disabled ? "pointer-events-none opacity-50" : "cursor-pointer"}
          `}
        >
          <input
            type="file"
            accept={ACCEPTED_FILE_TYPES.join(",")}
            onChange={handleFileInput}
            disabled={disabled}
            className="absolute inset-0 cursor-pointer opacity-0"
            aria-label="Upload expense"
          />
          <div className="relative flex size-20 items-center justify-center">
            <span className="absolute top-0 left-0 size-5 border-t-2 border-l-2 border-foreground/60 rounded-tl-sm" />
            <span className="absolute top-0 right-0 size-5 border-t-2 border-r-2 border-foreground/60 rounded-tr-sm" />
            <span className="absolute bottom-0 left-0 size-5 border-b-2 border-l-2 border-foreground/60 rounded-bl-sm" />
            <span className="absolute bottom-0 right-0 size-5 border-b-2 border-r-2 border-foreground/60 rounded-br-sm" />
            <Upload className="size-8 text-muted-foreground" />
          </div>
          <div className="text-center">
            <p className="font-medium">Drop an Expense</p>
            <p className="mt-1 text-sm text-muted-foreground">
              JPEG, PNG, WebP, HEIC, GIF, PDF (max {MAX_FILE_SIZE_MB}MB)
            </p>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="relative overflow-hidden rounded-lg border bg-muted/30">
            {isPdf ? (
              <PdfThumbnail
                url={preview}
                className="mx-auto max-h-80 w-auto object-contain"
                iconClassName="size-16"
              />
            ) : (
              <img
                src={preview}
                alt="Expense preview"
                className="mx-auto max-h-80 w-auto object-contain"
              />
            )}
            {!isProcessing && (
              <Button
                variant="outline"
                size="icon-sm"
                onClick={handleClear}
                className="absolute right-2 top-2 bg-background/80 backdrop-blur-sm"
                aria-label="Remove file"
              >
                <X className="size-4" />
              </Button>
            )}
          </div>

          <div className="flex gap-2">
            <Button
              onClick={handleSubmit}
              disabled={!selectedFile || isProcessing || disabled}
              className="flex-1"
            >
              {isProcessing ? (
                <>
                  <ImageIcon className="size-4 animate-pulse" />
                  Analyzing Expense...
                </>
              ) : (
                <>
                  <ImageIcon className="size-4" />
                  Parse Expense
                </>
              )}
            </Button>
            {!isProcessing && (
              <Button variant="outline" onClick={handleClear} disabled={disabled}>
                Clear
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
