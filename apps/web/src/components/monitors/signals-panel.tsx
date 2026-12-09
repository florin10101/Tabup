"use client"

import { useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import { Plus, Sparkles } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { SignalsListSkeleton } from "@/components/home/home-list-skeleton"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { MonitorItem } from "@/components/monitors/monitor-item"
import { ManualSignalEditor } from "@/components/monitors/manual-signal-editor"
import { useMonitors, deleteMonitorRequest, revalidateMonitors } from "@/lib/monitors/use-monitors"
import { useAssistantContext } from "@/lib/assistant/assistant-provider"
import type { MonitorRow } from "@/lib/monitors/types"

export function SignalsPanel({ enabled }: { enabled: boolean }) {
  const navigate = useNavigate()
  const { assistant } = useAssistantContext()
  const { monitors, isLoading, error, mutate } = useMonitors(enabled)
  const [isEditorOpen, setIsEditorOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<MonitorRow | null>(null)
  const [deleting, setDeleting] = useState(false)

  const { active, completed } = useMemo(() => {
    const activeRows: MonitorRow[] = []
    const completedRows: MonitorRow[] = []
    for (const monitor of monitors) {
      if (monitor.status === "completed") completedRows.push(monitor)
      else activeRows.push(monitor)
    }
    return { active: activeRows, completed: completedRows }
  }, [monitors])

  function openSignal(monitor: MonitorRow) {
    navigate(`/signals/${monitor.id}`)
  }

  function startSignalViaAssistant() {
    setIsEditorOpen(false)
    assistant.changeOpen(true)
    requestAnimationFrame(() => {
      assistant.textareaRef.current?.focus()
    })
  }

  async function confirmDelete() {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await deleteMonitorRequest(deleteTarget.id)
      toast.success("Signal deleted")
      setDeleteTarget(null)
      await mutate()
      revalidateMonitors()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete signal")
    } finally {
      setDeleting(false)
    }
  }

  if (isLoading) {
    return (
      <div className="flex flex-1 flex-col p-4">
        <SignalsListSkeleton />
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 px-4 py-12 text-center">
        <p className="text-sm text-muted-foreground">Couldn&apos;t load signals.</p>
        <Button variant="outline" size="sm" onClick={() => mutate()}>
          Retry
        </Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium text-foreground">Signals</h3>
          <p className="text-xs text-muted-foreground">Budget alerts and date reminders</p>
        </div>
        <Button size="sm" onClick={() => setIsEditorOpen(true)} className="gap-1.5">
          <Plus className="size-3.5" />
          Add signal
        </Button>
      </div>

      {active.length === 0 && completed.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border px-4 py-10 text-center">
          <div className="flex size-10 items-center justify-center rounded-full bg-muted">
            <Sparkles className="size-4 text-muted-foreground" />
          </div>
          <div>
            <p className="text-sm font-medium text-foreground">No signals yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Set up a budget signal or reminder, or ask the assistant to build one.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button size="sm" onClick={() => setIsEditorOpen(true)}>
              Add signal
            </Button>
            <Button size="sm" variant="outline" onClick={startSignalViaAssistant}>
              Build with AI
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {active.length > 0 && (
            <div className="flex flex-col gap-2">
              {active.map((monitor) => (
                <MonitorItem
                  key={monitor.id}
                  monitor={monitor}
                  onClick={openSignal}
                  onDeleteRequest={setDeleteTarget}
                />
              ))}
            </div>
          )}
          {completed.length > 0 && (
            <div className="flex flex-col gap-2">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Completed</p>
              {completed.map((monitor) => (
                <MonitorItem
                  key={monitor.id}
                  monitor={monitor}
                  onClick={openSignal}
                  onDeleteRequest={setDeleteTarget}
                />
              ))}
            </div>
          )}
        </div>
      )}

      <ManualSignalEditor
        open={isEditorOpen}
        onOpenChange={setIsEditorOpen}
        mode="create"
        onAskAI={startSignalViaAssistant}
        onSaved={() => {
          mutate()
          revalidateMonitors()
        }}
      />

      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete signal?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget
                ? `"${deleteTarget.name}" will be removed. This can't be undone.`
                : "This can't be undone."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                void confirmDelete()
              }}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? <Spinner className="size-4" /> : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
