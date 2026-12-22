
import { useState, useEffect, useMemo, useRef } from "react"
import { Loader2, CheckCircle2, AlertCircle, X, ImageIcon, Copy, FileText, Sparkles } from "lucide-react"
import { cn } from "@/lib/utils"
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog"

interface UploadItem {
  id: string
  file: File
  preview?: string
  status: "pending" | "converting" | "processing" | "saving" | "done" | "error" | "duplicate"
  error?: string
  receiptId?: string
}

// Remote processing receipt from database (for cross-device sync)
interface ProcessingReceipt {
  id: string
  image_pathname: string | null
  thumbnail_url?: string | null
  processing_status: 'pending' | 'processing' | 'completed' | 'failed' | null
  processing_error?: string | null
  duplicate_status?: string | null
  duplicate_of?: string | null
  vendor_name?: string | null
  total_amount?: number | null
  created_at: string
}

// Combined item for display
interface DisplayItem {
  id: string
  name: string
  preview?: string
  fallbackPreview?: string
  isPdf?: boolean
  status: "pending" | "converting" | "processing" | "saving" | "done" | "error" | "duplicate"
  error?: string
  isRemote: boolean
  isDuplicate?: boolean
  duplicateOf?: string | null
  vendorName?: string | null
  totalAmount?: number | null
}

interface InlineUploadQueueProps {
  items: UploadItem[]
  analyzingCount?: number
  processingReceipts?: ProcessingReceipt[]
  onDismiss: (id: string) => void
  onClearCompleted: () => void
  onAbort?: (id: string) => void
  onDuplicateClick?: (receiptId: string) => void
  onDeleteReceipt?: (receiptId: string) => void
}

function QueueThumb({ item, iconClassName }: { item: DisplayItem; iconClassName: string }) {
  const [src, setSrc] = useState(item.preview)
  useEffect(() => {
    setSrc(item.preview)
  }, [item.preview])

  if (!src) {
    return (
      <div className="flex size-full items-center justify-center">
        {item.isPdf ? (
          <FileText className={cn(iconClassName, "text-muted-foreground")} />
        ) : (
          <ImageIcon className={cn(iconClassName, "text-muted-foreground")} />
        )}
      </div>
    )
  }

  return (
    <img
      src={src}
      alt=""
      className="size-full object-cover"
      onError={() => {
        if (item.fallbackPreview && src !== item.fallbackPreview) setSrc(item.fallbackPreview)
        else setSrc(undefined)
      }}
    />
  )
}

export function InlineUploadQueue({ items, analyzingCount = 0, processingReceipts = [], onDismiss, onClearCompleted, onAbort, onDuplicateClick, onDeleteReceipt }: InlineUploadQueueProps) {
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [isVisible, setIsVisible] = useState(() => items.length > 0 || processingReceipts.length > 0 || analyzingCount > 0)
  const cardShownAtRef = useRef(0)

  // Merge local uploads with remote processing receipts
  const displayItems = useMemo((): DisplayItem[] => {
    // Convert local uploads to display items
    const localItems: DisplayItem[] = items.map(item => ({
      id: item.id,
      name: item.file.name,
      preview: item.preview,
      isPdf: item.file.type === 'application/pdf' || item.file.name.toLowerCase().endsWith('.pdf'),
      status: item.status,
      error: item.error,
      isRemote: false,
      isDuplicate: item.status === 'duplicate',
      duplicateOf: item.status === 'duplicate' ? item.receiptId : undefined,
    }))

    // Get receiptIds from local items to avoid duplicates
    const localReceiptIds = new Set(items.map(i => i.receiptId).filter(Boolean))

    // Convert remote processing receipts to display items (only those not already tracked locally)
    const remoteItems: DisplayItem[] = processingReceipts
      .filter(r => !localReceiptIds.has(r.id))
      .map(receipt => {
        // Determine status based on processing_status and duplicate_status
        let status: DisplayItem["status"]
        if (receipt.duplicate_status === 'potential') {
          status = 'duplicate'
        } else if (receipt.processing_status === 'pending') {
          status = 'processing'
        } else if (receipt.processing_status === 'processing') {
          status = 'saving'
        } else if (receipt.processing_status === 'failed') {
          status = 'error'
        } else {
          status = 'done'
        }

        // Build display name
        let name = receipt.image_pathname?.split('/').pop() || 'Receipt'
        if (receipt.vendor_name) {
          name = receipt.vendor_name
          if (receipt.total_amount) {
            name += ` - $${receipt.total_amount.toFixed(2)}`
          }
        }

        const isPdf = receipt.image_pathname?.toLowerCase().endsWith('.pdf') ?? false
        const fileUrl = !isPdf && receipt.image_pathname
          ? `/api/receipts/file?pathname=${encodeURIComponent(receipt.image_pathname)}`
          : undefined
        return {
          id: receipt.id,
          name,
          preview: receipt.thumbnail_url || fileUrl,
          fallbackPreview: receipt.thumbnail_url ? fileUrl : undefined,
          isPdf,
          status,
          error: receipt.processing_error || undefined,
          isRemote: true,
          isDuplicate: receipt.duplicate_status === 'potential',
          duplicateOf: receipt.duplicate_of,
          vendorName: receipt.vendor_name,
          totalAmount: receipt.total_amount,
        }
      })

    return [...localItems, ...remoteItems]
  }, [items, processingReceipts])
  
  const isAnalyzing = analyzingCount > 0
  const processingCount = displayItems.filter(i => 
    i.status === "pending" || i.status === "converting" || i.status === "processing" || i.status === "saving"
  ).length + (isAnalyzing ? 1 : 0)
  
  const errorCount = displayItems.filter(i => i.status === "error").length
  const duplicateCount = displayItems.filter(i => i.status === "duplicate").length
  const doneCount = displayItems.filter(i => i.status === "done").length
  const hasItems = displayItems.length > 0 || isAnalyzing
  const allFinished = hasItems && processingCount === 0

  useEffect(() => {
    if (hasItems) cardShownAtRef.current = Date.now()
  }, [hasItems])

  // Auto-show when items arrive, auto-hide when all done (with delay)
  useEffect(() => {
    if (hasItems && processingCount > 0) {
      setIsVisible(true)
    } else if (allFinished && errorCount === 0 && duplicateCount === 0 && doneCount > 0) {
      // Hide after 2 seconds when all complete without errors or duplicates
      const timer = setTimeout(() => {
        setIsVisible(false)
        setIsModalOpen(false)
        onClearCompleted()
      }, 2000)
      return () => clearTimeout(timer)
    } else if (allFinished && (errorCount > 0 || duplicateCount > 0)) {
      // Keep visible if there are errors or duplicates needing attention
      setIsVisible(true)
    } else if (!hasItems) {
      setIsVisible(false)
      setIsModalOpen(false)
    }
  }, [hasItems, processingCount, allFinished, errorCount, duplicateCount, doneCount, onClearCompleted])

  const showImmediately = hasItems && processingCount > 0
  if (!(isVisible || showImmediately) || !hasItems) return null

  // Status text
  const statusText = (() => {
    const parts = []
    if (isAnalyzing) {
      parts.push(`Analyzing ${analyzingCount} photo${analyzingCount > 1 ? 's' : ''}`)
    }
    const itemProcessingCount = processingCount - (isAnalyzing ? 1 : 0)
    if (itemProcessingCount > 0) {
      parts.push(`${itemProcessingCount} processing`)
    }
    if (duplicateCount > 0) {
      parts.push(`${duplicateCount} duplicate${duplicateCount > 1 ? 's' : ''}`)
    }
    if (errorCount > 0) {
      parts.push(`${errorCount} failed`)
    }
    if (parts.length === 0 && doneCount > 0) {
      return `${doneCount} complete`
    }
    return parts.join(', ') || ""
  })()

  // Get stage info for an item
  const getStageInfo = (status: DisplayItem["status"]) => {
    // Stages: Upload (send file to server), Process (AI parsing), Save (complete)
    const stages = ["Upload", "Process", "Save"]
    const stageIndex = status === "pending" ? 0 
      : status === "converting" ? 0
      : status === "processing" ? 0  // Still uploading to server
      : status === "saving" ? 1      // AI processing happening server-side
      : status === "done" ? 3 
      : status === "duplicate" ? 3   // Completed but flagged as duplicate
      : -1
    return { stages, stageIndex }
  }

  // Handle abort/cancel
  const handleAbort = (id: string) => {
    if (onAbort) {
      onAbort(id)
    } else {
      onDismiss(id)
    }
  }

  // Handle duplicate click
  const handleDuplicateClick = (item: DisplayItem) => {
    if (item.isDuplicate && onDuplicateClick) {
      setIsModalOpen(false)
      // For local file hash duplicates, duplicateOf is the existing receipt ID
      // For remote potential duplicates, id is the new receipt ID
      const receiptId = item.isRemote ? item.id : item.duplicateOf
      if (receiptId) {
        onDuplicateClick(receiptId)
      }
    }
  }

  return (
    <>
      {/* Collapsed bar - always visible, opens modal on click */}
      <button
        onClick={() => {
          // Ignore the click that triggered the upload if it lands on the card as it appears under the pointer
          if (Date.now() - cardShownAtRef.current < 600) return
          setIsModalOpen(true)
        }}
        className="mb-3 flex w-full items-center gap-3 rounded-2xl border bg-card p-3 text-left transition-colors hover:bg-muted/50"
      >
        {/* Stacked thumbnails */}
        <div className="relative flex h-10 w-14 flex-shrink-0 items-center justify-center">
          {displayItems.length === 0 && isAnalyzing && (
            <div className="absolute left-0 flex size-9 items-center justify-center overflow-hidden rounded-lg border-2 border-card bg-primary/10 shadow-sm">
              <Sparkles className="size-4 animate-pulse text-primary" />
            </div>
          )}
          {displayItems.slice(0, 3).map((item, i) => (
            <div
              key={item.id}
              className={cn(
                "absolute size-9 overflow-hidden rounded-lg border-2 border-card bg-muted shadow-sm",
                i === 0 && "z-30 left-0",
                i === 1 && "z-20 left-2",
                i === 2 && "z-10 left-4"
              )}
              style={{ transform: `rotate(${(i - 1) * 3}deg)` }}
            >
              <QueueThumb item={item} iconClassName="size-4" />
            </div>
          ))}
          {displayItems.length > 3 && (
            <div className="absolute right-0 z-40 flex size-5 items-center justify-center rounded-full bg-muted text-[10px] font-medium">
              +{displayItems.length - 3}
            </div>
          )}
        </div>

        {/* Status indicator */}
        <div className="flex flex-1 items-center gap-2">
          {processingCount > 0 ? (
            <Loader2 className="size-4 animate-spin text-primary" />
          ) : duplicateCount > 0 ? (
            <Copy className="size-4 text-warning" />
          ) : errorCount > 0 ? (
            <AlertCircle className="size-4 text-destructive" />
          ) : (
            <CheckCircle2 className="size-4 text-success" />
          )}
          <span className={cn(
            "text-sm font-medium",
            errorCount > 0 && processingCount === 0 && duplicateCount === 0 && "text-destructive",
            duplicateCount > 0 && processingCount === 0 && "text-warning"
          )}>
            {statusText}
          </span>
        </div>
      </button>

      {/* Modal with detailed list */}
      <ResponsiveDialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <ResponsiveDialogContent>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>Uploader</ResponsiveDialogTitle>
          </ResponsiveDialogHeader>
          
          <ResponsiveDialogBody>
            <div className="space-y-2">
              {isAnalyzing && (
                <div className="flex items-center gap-3 rounded-lg border bg-muted/30 p-3" role="status" aria-live="polite">
                  <div className="flex size-12 flex-shrink-0 items-center justify-center rounded-lg bg-primary/10">
                    <Sparkles className="size-5 animate-pulse text-primary" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      Analyzing {analyzingCount} photo{analyzingCount > 1 ? 's' : ''}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Checking which photos belong to the same expense
                    </p>
                  </div>
                  <Loader2 className="size-5 flex-shrink-0 animate-spin text-muted-foreground" />
                </div>
              )}
              {displayItems.map((item) => {
                const { stages, stageIndex } = getStageInfo(item.status)
                const isInProgress = item.status !== "done" && item.status !== "error" && item.status !== "duplicate"
                const isDuplicate = item.status === "duplicate"
                
                return (
                  <div
                    key={item.id}
                    className={cn(
                      "flex items-center gap-3 rounded-lg border p-3 bg-muted/30",
                      isDuplicate && "cursor-pointer hover:bg-muted/50"
                    )}
                    onClick={() => isDuplicate && handleDuplicateClick(item)}
                  >
                    {/* Thumbnail */}
                    <div className="size-12 flex-shrink-0 overflow-hidden rounded-lg bg-muted">
                      <QueueThumb item={item} iconClassName="size-5" />
                    </div>

                    {/* Content */}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{item.name}</p>
                      
                      {item.status === "error" ? (
                        <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2 py-0.5 text-[10px] font-medium text-destructive">
                          <AlertCircle className="size-3" />
                          Failed
                        </span>
                      ) : item.status === "duplicate" ? (
                        <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 text-[10px] font-medium text-warning">
                          <Copy className="size-3" />
                          Potential duplicate
                        </span>
                      ) : item.status === "done" ? (
                        <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-[10px] font-medium text-success">
                          <CheckCircle2 className="size-3" />
                          Complete
                        </span>
                      ) : (
                        <div className="mt-1.5 flex items-center gap-1">
                          {stages.map((stage, i) => {
                            const isComplete = stageIndex > i
                            const isCurrent = stageIndex === i
                            return (
                              <div key={stage} className="flex items-center gap-1">
                                <div className={cn(
                                  "flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-medium transition-colors",
                                  isComplete && "bg-success/15 text-success",
                                  isCurrent && "bg-primary/10 text-primary",
                                  !isComplete && !isCurrent && "bg-muted text-muted-foreground"
                                )}>
                                  {isCurrent && <Loader2 className="size-2 animate-spin" />}
                                  {stage}
                                </div>
                                {i < stages.length - 1 && (
                                  <span className="text-[10px] text-muted-foreground/40">›</span>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </div>

                    {/* Action button */}
                    {item.status === "done" ? (
                      <div className="size-5 flex-shrink-0" /> 
                    ) : item.status === "duplicate" ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          if (item.isRemote && onDeleteReceipt) {
                            onDeleteReceipt(item.id)
                          } else {
                            onDismiss(item.id)
                          }
                        }}
                        className="flex-shrink-0 rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        <X className="size-4" />
                      </button>
                    ) : item.status === "error" ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          if (item.isRemote && onDeleteReceipt) {
                            onDeleteReceipt(item.id)
                          } else {
                            onDismiss(item.id)
                          }
                        }}
                        className="flex-shrink-0 rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        <X className="size-4" />
                      </button>
                    ) : item.isRemote ? (
                      <Loader2 className="size-5 flex-shrink-0 animate-spin text-muted-foreground" />
                    ) : (
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          handleAbort(item.id)
                        }}
                        className="flex-shrink-0 rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                        aria-label={isInProgress ? "Cancel" : "Dismiss"}
                        title={isInProgress ? "Cancel upload" : "Dismiss"}
                      >
                        <X className="size-4" />
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          </ResponsiveDialogBody>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </>
  )
}
