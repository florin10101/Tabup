
import { useState } from "react"
import { Loader2, CheckCircle2, AlertCircle, X } from "lucide-react"

export type UploadStatus = "pending" | "converting" | "processing" | "saving" | "done" | "error"

interface UploadItem {
  id: string
  status: UploadStatus
  file: { name: string }
  preview?: string
  error?: string
}

interface MobileUploadPillProps {
  uploadQueue: UploadItem[]
  onDismiss: (id: string) => void
}

export function MobileUploadPill({ uploadQueue, onDismiss }: MobileUploadPillProps) {
  const [expanded, setExpanded] = useState(false)

  const activeCount = uploadQueue.filter(i => i.status !== "done" && i.status !== "error").length
  const errorCount = uploadQueue.filter(i => i.status === "error").length
  const allFinished = activeCount === 0
  const hasErrors = errorCount > 0

  return (
    <div className="fixed right-3 z-50 flex flex-col items-end gap-2 pointer-events-auto md:hidden" style={{ bottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}>
      {/* Expanded popover */}
      {expanded && (
        <div className="w-72 rounded-xl border border-border bg-popover text-popover-foreground shadow-lg overflow-hidden animate-in fade-in slide-in-from-bottom-2 duration-200">
          <div className="flex items-center justify-between px-3 py-2.5 border-b border-border">
            <span className="text-xs font-semibold">
              {allFinished
                ? hasErrors ? `${errorCount} failed` : "All saved"
                : `${activeCount} uploading…`}
            </span>
            <button
              onClick={() => setExpanded(false)}
              className="text-muted-foreground hover:text-foreground transition-colors"
              aria-label="Close"
            >
              <X className="size-3.5" />
            </button>
          </div>
          <div className="max-h-60 overflow-y-auto divide-y divide-border">
            {uploadQueue.map(item => {
              const stages = ["pending", "converting", "processing", "saving", "done"]
              const currentStageIndex = stages.indexOf(item.status === "error" ? "pending" : item.status)
              return (
                <div key={item.id} className="flex items-center gap-3 px-3 py-2.5">
                  {item.preview && (
                    <div className="size-8 flex-shrink-0 overflow-hidden rounded bg-muted">
                      <img src={item.preview} alt="" className="size-full object-cover" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium">{item.file.name}</p>
                    {item.status === "error" ? (
                      <p className="text-[11px] text-destructive">{item.error || "Failed"}</p>
                    ) : item.status === "done" ? (
                      <p className="text-[11px] text-success">Saved</p>
                    ) : (
                      <div className="mt-1 flex items-center gap-1">
                        {["Upload", "Process", "Save"].map((stage, i) => {
                          const stageMap: Record<number, number> = { 0: 1, 1: 2, 2: 3 }
                          const isComplete = currentStageIndex > stageMap[i]
                          const isCurrent = currentStageIndex === stageMap[i]
                          return (
                            <div key={stage} className="flex items-center gap-1">
                              <div className={`flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-medium transition-colors duration-200 ${
                                isComplete ? "bg-success/15 text-success" :
                                isCurrent ? "bg-blue-100 text-blue-700" :
                                "bg-muted text-muted-foreground"
                              }`}>
                                {isCurrent && <Loader2 className="size-2 animate-spin" />}
                                {stage}
                              </div>
                              {i < 2 && <span className="text-muted-foreground/40 text-[10px]">›</span>}
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                  {item.status === "done" && <CheckCircle2 className="size-4 flex-shrink-0 text-success" />}
                  {item.status === "error" && (
                    <button
                      onClick={() => onDismiss(item.id)}
                      className="ml-1 flex-shrink-0 text-muted-foreground hover:text-foreground transition-colors"
                      aria-label="Dismiss error"
                    >
                      <X className="size-4" />
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Icon-only pill button */}
      <button
        onClick={() => setExpanded(v => !v)}
        className={`flex items-center justify-center rounded-full border bg-background shadow-lg p-3 transition-all ${
          hasErrors && allFinished ? "border-destructive/50" : "border-border"
        }`}
        aria-label="Upload status"
      >
        {allFinished ? (
          hasErrors
            ? <AlertCircle className="size-4 text-destructive" />
            : <CheckCircle2 className="size-4 text-success" />
        ) : (
          <Loader2 className="size-4 animate-spin text-muted-foreground" />
        )}
      </button>
    </div>
  )
}
