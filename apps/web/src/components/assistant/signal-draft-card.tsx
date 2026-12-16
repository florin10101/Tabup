"use client"

/**
 * Interactive draft card rendered in the assistant transcript when the AI
 * proposes a new signal or an edit to an existing one. The user reviews the
 * fully-editable draft (chips) and confirms - only then is it written to the
 * monitors API. On success it collapses into the same read-only MonitorCard
 * the rest of the chat uses, so the numbers always agree.
 */

import { useState } from "react"
import { toast } from "sonner"
import { CheckCircle2, Sparkles, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { IntentSummary } from "@/components/monitors/intent-summary"
import { ReferencesEditor } from "@/components/monitors/references-editor"
import { MonitorCard } from "@/components/assistant/monitor-card"
import { buildMonitorInput } from "@/lib/monitors/intent"
import { createMonitorRequest, updateMonitorRequest } from "@/lib/monitors/use-monitors"
import type { MonitorIntent } from "@/lib/monitors/parse-schema"
import type { MonitorConfig, MonitorRow, SignalReference } from "@/lib/monitors/types"

type Phase = "editing" | "saving" | "saved" | "dismissed"

export function SignalDraftCard({
  draft,
  mode,
  monitorId,
  existingConfig,
  onSaved,
  resolution,
  onResolve,
}: {
  draft: MonitorIntent
  mode: "create" | "edit"
  monitorId?: string
  existingConfig?: MonitorConfig | null
  onSaved?: () => void
  resolution?: Record<string, unknown>
  onResolve?: (resolution: Record<string, unknown>) => void
}) {
  const initialStatus = resolution?.status
  const [intent, setIntent] = useState<MonitorIntent>(draft)
  const [phase, setPhase] = useState<Phase>(
    initialStatus === "saved" || initialStatus === "dismissed" ? initialStatus : "editing",
  )
  const [savedMonitor, setSavedMonitor] = useState<MonitorRow | null>(
    (resolution?.monitor as MonitorRow | null) ?? null,
  )

  const isTrackOnly = intent.kind === "budget" && intent.trackOnly

  async function handleConfirm() {
    setPhase("saving")
    try {
      const { name, type, config } = buildMonitorInput(intent, existingConfig)
      const result =
        mode === "edit" && monitorId
          ? await updateMonitorRequest({ id: monitorId, name, config })
          : await createMonitorRequest({ name, type, config })

      const monitor = (result?.monitor as MonitorRow) ?? null
      setSavedMonitor(monitor)
      setPhase("saved")
      onResolve?.({ status: "saved", monitor })
      onSaved?.()
    } catch (error) {
      setPhase("editing")
      toast.error(error instanceof Error ? error.message : "Failed to save signal")
    }
  }

  if (phase === "dismissed") {
    return (
      <div className="flex items-center gap-1.5 rounded-full border border-border bg-muted px-2.5 py-1 text-xs text-muted-foreground">
        <X className="size-3" />
        <span>Draft dismissed</span>
      </div>
    )
  }

  if (phase === "saved") {
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <CheckCircle2 className="size-3.5 text-primary" />
          <span>{mode === "edit" ? "Signal updated" : "Signal created"}</span>
        </div>
        {savedMonitor && <MonitorCard monitor={savedMonitor} />}
      </div>
    )
  }

  const saving = phase === "saving"

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4">
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Sparkles className="size-3.5" />
        <span>{mode === "edit" ? "Review your changes" : "Review your new signal"}</span>
      </div>

      <IntentSummary intent={intent} onChange={setIntent} />
      {intent.kind === "date" && (
        <ReferencesEditor
          references={(intent.references as SignalReference[] | undefined) ?? []}
          onChange={(references) => setIntent({ ...intent, references })}
          disabled={saving}
        />
      )}

      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setPhase("dismissed")
            onResolve?.({ status: "dismissed" })
          }}
          disabled={saving}
          className="flex-none"
        >
          Dismiss
        </Button>
        <Button size="sm" onClick={handleConfirm} disabled={saving} className="flex-1">
          {saving ? (
            <Spinner className="size-4" />
          ) : mode === "edit" ? (
            "Save changes"
          ) : isTrackOnly ? (
            "Create tracker"
          ) : (
            "Create signal"
          )}
        </Button>
      </div>
    </div>
  )
}
