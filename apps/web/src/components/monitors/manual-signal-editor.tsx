"use client"

/**
 * Manual create/edit surface for a signal (tracker or date reminder).
 * This is the primary way to set up a signal — the assistant chat remains a
 * secondary path (see `onAskAI` in create mode, and the "Ask AI" button on the
 * signal detail page).
 *
 * Reuses the same `IntentSummary` chip editor the AI draft card uses, and
 * the same `buildMonitorInput`/create/update requests, so manual and
 * AI-assisted signals stay perfectly in sync.
 */

import { useEffect, useState } from "react"
import { toast } from "sonner"
import { LineChart, Sparkles, CalendarClock } from "lucide-react"
import { Button } from "@/components/ui/button"
import { IntentSummary } from "@/components/monitors/intent-summary"
import { ReferencesEditor } from "@/components/monitors/references-editor"
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogBody,
  ResponsiveDialogFooter,
  ResponsiveDialogTitle,
  ResponsiveDialogConfirm,
} from "@/components/ui/responsive-dialog"
import { buildMonitorInput, monitorToIntent } from "@/lib/monitors/intent"
import { createMonitorRequest, updateMonitorRequest } from "@/lib/monitors/use-monitors"
import type { BudgetIntent, DateIntent, MonitorIntent } from "@/lib/monitors/parse-schema"
import type { MonitorRow, SignalReference } from "@/lib/monitors/types"

function defaultBudgetIntent(): BudgetIntent {
  return {
    kind: "budget",
    name: "",
    matchValues: [],
    amount: 100,
    period: "annual",
    trackOnly: true,
  }
}

function defaultDateIntent(): DateIntent {
  const dueDate = new Date()
  dueDate.setDate(dueDate.getDate() + 7)
  return {
    kind: "date",
    name: "",
    dueDate: dueDate.toISOString().split("T")[0],
    reminderDaysBefore: 3,
    vendorName: null,
    recurring: false,
    cadence: "monthly",
  }
}

type Step = "type" | "form"

export type SignalStarter = "tracker" | "date"

function intentForStarter(starter: SignalStarter): MonitorIntent {
  if (starter === "date") return defaultDateIntent()
  return defaultBudgetIntent()
}

export function ManualSignalEditor({
  open,
  onOpenChange,
  mode,
  monitor,
  onSaved,
  onSaving,
  onAskAI,
  focusAmount = false,
  initialKind,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  mode: "create" | "edit"
  monitor?: MonitorRow | null
  onSaved?: (monitor: MonitorRow) => void
  /** Called as soon as Save is pressed, right before the dialog closes. */
  onSaving?: () => void
  onAskAI?: () => void
  /** Edit mode only: turn the spend alert on and focus its limit input when opened. */
  focusAmount?: boolean
  /** Create mode only: skip the type picker and open straight to this kind of signal. */
  initialKind?: SignalStarter | null
}) {
  const [step, setStep] = useState<Step>(mode === "edit" ? "form" : "type")
  const [intent, setIntent] = useState<MonitorIntent | null>(mode === "edit" && monitor ? monitorToIntent(monitor) : null)
  const [saving, setSaving] = useState(false)

  // Reset local state whenever the dialog transitions closed -> open, or the
  // target monitor changes while editing.
  useEffect(() => {
    if (!open) return
    if (mode === "edit" && monitor) {
      const next = monitorToIntent(monitor)
      setIntent(
        focusAmount && next.kind === "budget"
          ? { ...next, trackOnly: false, amount: next.amount > 0 ? next.amount : 100 }
          : next,
      )
      setStep("form")
    } else if (initialKind) {
      setIntent(intentForStarter(initialKind))
      setStep("form")
    } else {
      setIntent(null)
      setStep("type")
    }
    setSaving(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, monitor?.id])

  function selectType(kind: SignalStarter) {
    setIntent(intentForStarter(kind))
    setStep("form")
  }

  async function handleSave() {
    if (!intent) return
    let input: ReturnType<typeof buildMonitorInput>
    try {
      input = buildMonitorInput(intent, monitor?.config ?? null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save signal")
      return
    }

    // Saving can take a while (keyword resolution, spend sweep, indexing), so
    // hand off to the list's loading state instead of holding the dialog open.
    const { name, type, config } = input
    const isEdit = mode === "edit" && !!monitor
    onSaving?.()
    onOpenChange(false)
    try {
      const result = isEdit
        ? await updateMonitorRequest({ id: monitor!.id, name, config })
        : await createMonitorRequest({ name, type, config })

      toast.success(isEdit ? "Signal updated" : "Signal created")
      if (result?.monitor) onSaved?.(result.monitor as MonitorRow)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save signal")
    }
  }

  const isTrackOnly = intent?.kind === "budget" && intent.trackOnly
  const saveLabel = mode === "edit" ? "Save changes" : isTrackOnly ? "Create tracker" : "Create signal"
  const showBack = step === "form" && mode === "create"

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent height={step === "form" ? "tall" : "auto"}>
        <ResponsiveDialogHeader onBack={showBack ? () => setStep("type") : undefined} backDisabled={saving}>
          <ResponsiveDialogTitle>{mode === "edit" ? "Edit Signal" : "New Signal"}</ResponsiveDialogTitle>
        </ResponsiveDialogHeader>

        <ResponsiveDialogBody>
          {step === "type" ? (
            <div className="flex flex-col gap-3">
              <button
                type="button"
                onClick={() => selectType("tracker")}
                className="flex items-center gap-3 rounded-lg border border-border px-3 py-2.5 text-left transition-colors hover:bg-muted/50"
              >
                <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted">
                  <LineChart className="size-4 text-muted-foreground" />
                </div>
                <div>
                  <p className="text-sm">Tracker</p>
                  <p className="text-xs text-muted-foreground">Track expense trends and set spend alerts</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => selectType("date")}
                className="flex items-center gap-3 rounded-lg border border-border px-3 py-2.5 text-left transition-colors hover:bg-muted/50"
              >
                <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted">
                  <CalendarClock className="size-4 text-muted-foreground" />
                </div>
                <div>
                  <p className="text-sm">Date reminder</p>
                  <p className="text-xs text-muted-foreground">One-time or recurring</p>
                </div>
              </button>

              {onAskAI && (
                <button
                  type="button"
                  onClick={onAskAI}
                  className="flex items-center gap-3 rounded-lg border border-border px-3 py-2.5 text-left transition-colors hover:bg-muted/50"
                >
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted">
                    <Sparkles className="size-4 text-muted-foreground" />
                  </div>
                  <div>
                    <p className="text-sm">Build with AI</p>
                    <p className="text-xs text-muted-foreground">Describe it in chat, AI sets it up</p>
                  </div>
                </button>
              )}
            </div>
          ) : intent ? (
            <>
              <IntentSummary intent={intent} onChange={setIntent} highlightAmount={focusAmount && mode === "edit"} />
              {intent.kind === "date" && (
                <ReferencesEditor
                  references={(intent.references as SignalReference[] | undefined) ?? []}
                  onChange={(references) => setIntent({ ...intent, references })}
                  disabled={saving}
                />
              )}
            </>
          ) : null}
        </ResponsiveDialogBody>

        {step === "form" && intent && (
          <ResponsiveDialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={saving} className="text-muted-foreground">
              Cancel
            </Button>
            <ResponsiveDialogConfirm label={saveLabel} onClick={handleSave} loading={saving} />
          </ResponsiveDialogFooter>
        )}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
