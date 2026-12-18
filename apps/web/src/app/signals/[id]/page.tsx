import { useEffect, useState, useSyncExternalStore } from "react"
import { useNavigate, useParams, useSearchParams } from "react-router-dom"
import { onAuthStateChanged } from "firebase/auth"
import { toast } from "sonner"
import type { DateRange } from "react-day-picker"
import { ArrowLeft, Bell, Sparkles, PenLine, Plus, Trash2, X, CalendarRange } from "lucide-react"
import { Button } from "@/components/ui/button"
import { NativeSlot } from "@/components/native/native-slot"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { DateRangePickerDialog } from "@/components/ui/date-picker-dialog"
import { SegmentedControl, segmentedItemClassName } from "@/components/ui/segmented-control"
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
import { auth } from "@/lib/firebase"
import { useAssistantContext, useReportFooterInset } from "@/lib/assistant/assistant-provider"
import { useUpdatingSignalIds } from "@/lib/monitors/pending-signals"
import { useMonitorReceipts, deleteMonitorRequest, updateMonitorRequest, revalidateMonitors, setMonitorConfigInCache, type MonitorReceiptsRange, type ObjectiveReceipt } from "@/lib/monitors/use-monitors"
import { SpendAlertStrip } from "@/components/monitors/spend-alert-strip"
import { ManualSignalEditor } from "@/components/monitors/manual-signal-editor"
import { ReturnWindowCard } from "@/components/monitors/return-window-card"
import { ReceiptDetail } from "../../receipt/[id]/page"

function readSafeAreaTop() {
  const probe = document.createElement('div')
  probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;height:env(safe-area-inset-top)'
  document.documentElement.appendChild(probe)
  const height = probe.getBoundingClientRect().height
  probe.remove()
  return height
}
import { ExpenseSummary } from "@/components/monitors/expense-summary"
import { ReturnInstructions } from "@/components/monitors/return-instructions"
import { SignalReferences } from "@/components/monitors/signal-references"
import { TrackerCharts } from "@/components/monitors/tracker-trend"
import { ObjectiveReview } from "@/components/monitors/objective-review"
import { effectiveDate } from "@/lib/monitors/engine"
import type { TrendBucket } from "@/lib/monitors/tracker"
import type { BudgetMonitorConfig, DateMonitorConfig, TrackerMetric } from "@/lib/monitors/types"

// Matches Tailwind's `lg` breakpoint: below it there is no room for a side-by-side split.
const NARROW_QUERY = "(max-width: 1023px)"

function subscribeToNarrow(onChange: () => void) {
  const mql = window.matchMedia(NARROW_QUERY)
  mql.addEventListener("change", onChange)
  return () => mql.removeEventListener("change", onChange)
}

function useIsNarrow() {
  return useSyncExternalStore(
    subscribeToNarrow,
    () => window.matchMedia(NARROW_QUERY).matches,
    () => false,
  )
}

// Quick presets a user can tap to temporarily widen/narrow the window a
// budget signal is viewed through, without touching the signal's own
// recurring-period config. `days: null` means "all time".
const SPAN_OPTIONS: { id: string; label: string; days: number | null; copy: string }[] = [
  { id: "1w", label: "1W", days: 7, copy: "in the last week" },
  { id: "1m", label: "1M", days: 30, copy: "in the last month" },
  { id: "6m", label: "6M", days: 182, copy: "in the last 6 months" },
  {
    id: "ytd",
    label: "YTD",
    days: Math.floor((Date.now() - Date.UTC(new Date().getUTCFullYear(), 0, 1)) / 86400000),
    copy: "year to date",
  },
]

const ALL_TIME_OPTION = { id: "all", label: "All", days: null, copy: "across all time" }

function isoDay(date: Date): string {
  return date.toISOString().split("T")[0]
}

export default function SignalDetailPage() {
  const navigate = useNavigate()
  const isNarrow = useIsNarrow()
  const { id } = useParams()
  const monitorId = id ?? null
  const [searchParams] = useSearchParams()

  // The receipt shown beside the signal lives in the URL so refresh and the
  // browser back button behave naturally.
  const openReceiptId = searchParams.get("receipt")
  const openReceipt = (receiptId: string) => {
    if (!monitorId) return
    navigate(`/signals/${monitorId}?receipt=${receiptId}`, { replace: false })
  }
  const closeReceipt = () => {
    if (!monitorId) return
    navigate(`/signals/${monitorId}`, { replace: false })
  }

  const [isCheckingAuth, setIsCheckingAuth] = useState(true)
  const [isAuthed, setIsAuthed] = useState(false)
  const [isBusy, setIsBusy] = useState(false)
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [showEditDialog, setShowEditDialog] = useState(false)
  const [focusAmount, setFocusAmount] = useState(false)
  const openEditor = (withAlertFocus: boolean) => {
    setFocusAmount(withAlertFocus)
    setShowEditDialog(true)
  }
  // null = use the signal's own recurring period (default, server-computed).
  // "custom" = a user-picked date range (see customRange below). Any other
  // value is a preset from SPAN_OPTIONS. All are temporary, client-side-only
  // overrides that never touch the signal's saved config.
  const [spanId, setSpanId] = useState<string | null>(null)
  const [customRange, setCustomRange] = useState<DateRange | undefined>(undefined)
  const [isCustomPickerOpen, setIsCustomPickerOpen] = useState(false)
  // A day/week/month picked on the chart narrows the expense list below it.
  const [bucket, setBucket] = useState<TrendBucket | null>(null)

  // The range bar pins under the page header; a hairline appears once content
  // scrolls beneath it. A zero-height sentinel just above the bar tells us when
  // it has left the viewport area below the header. The header is 61px from
  // `sm` up, but 69px on mobile where icon buttons get a 44px touch target.
  const [rangeSentinel, setRangeSentinel] = useState<HTMLDivElement | null>(null)
  const [isRangeStuck, setIsRangeStuck] = useState(false)
  useEffect(() => {
    if (!rangeSentinel) return
    const safeTop = readSafeAreaTop()
    const headerHeight = (window.matchMedia("(min-width: 640px)").matches ? 61 : 69) + safeTop
    const threshold = headerHeight + 7
    const observer = new IntersectionObserver(
      ([entry]) => setIsRangeStuck(!entry.isIntersecting && entry.boundingClientRect.top < threshold),
      { rootMargin: `-${threshold}px 0px 0px 0px`, threshold: 0 },
    )
    observer.observe(rangeSentinel)
    return () => observer.disconnect()
  }, [rangeSentinel])

  // Reset the temporary span whenever the user navigates to a different signal.
  useEffect(() => {
    setSpanId(null)
    setCustomRange(undefined)
  }, [monitorId])

  // Buckets are only meaningful inside the range they were picked from.
  useEffect(() => {
    setBucket(null)
  }, [monitorId, spanId, customRange])

  const footerRef = useReportFooterInset()
  const { assistant } = useAssistantContext()
  const openAssistant = () => {
    assistant.changeOpen(true)
    requestAnimationFrame(() => assistant.textareaRef.current?.focus())
  }

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (!user) {
        navigate("/auth/login")
      } else {
        setIsAuthed(true)
      }
      setIsCheckingAuth(false)
    })
    return unsubscribe
  }, [navigate])

  // The spend alert always uses the signal's own period, independent of the span picker.
  const native = useMonitorReceipts(isAuthed ? monitorId : null, null)
  const nativeConfig = native.monitor?.type === "budget" ? (native.monitor.config as BudgetMonitorConfig) : null
  const hasOwnWindow = nativeConfig !== null
  const spanOptions = [...SPAN_OPTIONS, ALL_TIME_OPTION]
  const taxYear = nativeConfig?.taxYear ?? null
  const ownPresetId = nativeConfig?.period === "weekly" ? "1w" : nativeConfig?.period === "annual" ? "ytd" : "1m"
  const isTaxYearDefault = spanId === null && hasOwnWindow && taxYear !== null
  const isOwnPeriodDefault = spanId === null && hasOwnWindow && taxYear === null
  const defaultSpanId = hasOwnWindow && taxYear === null ? ownPresetId : null
  const effectiveSpanId = spanId ?? defaultSpanId
  const activeSpanOption = effectiveSpanId
    ? [...SPAN_OPTIONS, ALL_TIME_OPTION].find((option) => option.id === effectiveSpanId) ?? null
    : null
  const isPickedCustomActive = spanId === "custom" && Boolean(customRange?.from)
  const isCustomActive = isPickedCustomActive || isTaxYearDefault
  const customFrom = isPickedCustomActive ? customRange!.from! : null
  const customTo = isPickedCustomActive ? customRange!.to ?? customRange!.from! : null
  const displayedCustomRange: DateRange | undefined = isTaxYearDefault
    ? { from: new Date(taxYear!, 0, 1), to: new Date(taxYear!, 11, 31) }
    : customRange
  const range: MonitorReceiptsRange = isPickedCustomActive
    ? { from: isoDay(customFrom!), to: isoDay(customTo!) }
    : isTaxYearDefault
      ? { from: `${taxYear}-01-01`, to: `${taxYear}-12-31` }
      : isOwnPeriodDefault
        ? null
        : activeSpanOption
          ? activeSpanOption.days === null
            ? "all"
            : { from: isoDay(new Date(Date.now() - activeSpanOption.days * 86400000)), to: isoDay(new Date()) }
          : null

  const {
    monitor, receipts, periodStart, periodEnd, pendingJudgment,
    untaggedReceipts, unclearItems, isLoading, error,
  } = useMonitorReceipts(
    isAuthed ? monitorId : null,
    range,
    spanOptions.map((option): MonitorReceiptsRange =>
      option.days === null
        ? "all"
        : { from: isoDay(new Date(Date.now() - option.days * 86400000)), to: isoDay(new Date()) },
    ),
  )

  // Only the very first load blanks the page. Changing the date range keeps the
  // previous data on screen while the new range loads.
  const updatingSignalIds = useUpdatingSignalIds()
  const isSaving = monitorId ? updatingSignalIds.has(monitorId) : false
  const isRangeLoading = (isLoading && Boolean(monitor)) || (isSaving && Boolean(monitor))

  if (isCheckingAuth || (isAuthed && isLoading && !monitor)) {
    return (
      <main className="flex h-dvh flex-col items-center justify-center bg-background p-4">
        <Spinner className="size-8" />
      </main>
    )
  }

  if (error || !monitor) {
    return (
      <main className="flex h-dvh flex-col items-center justify-center gap-3 bg-background p-4 text-center">
        <p className="text-sm text-muted-foreground">This signal could not be found.</p>
        <Button variant="outline" size="sm" onClick={() => navigate("/?tab=signals")}>
          Back home
        </Button>
      </main>
    )
  }

  const isBudget = monitor.type === "budget"
  const config = isBudget ? (monitor.config as BudgetMonitorConfig) : null
  const dateConfig = !isBudget ? (monitor.config as DateMonitorConfig) : null

  async function handleDelete() {
    setIsBusy(true)
    try {
      await deleteMonitorRequest(monitor!.id)
      revalidateMonitors()
      toast.success("Signal removed")
      navigate("/?tab=signals")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete signal")
      setIsBusy(false)
      setShowDeleteDialog(false)
    }
  }

  async function handleChartsChange(charts: TrackerMetric[]) {
    const previousConfig = config!
    setMonitorConfigInCache(monitor!.id, { ...previousConfig, charts })
    try {
      await updateMonitorRequest(
        {
          id: monitor!.id,
          config: { ...previousConfig, charts } as unknown as Record<string, unknown>,
        },
        { silent: true },
      )
      revalidateMonitors()
    } catch (err) {
      setMonitorConfigInCache(monitor!.id, previousConfig)
      toast.error(err instanceof Error ? err.message : "Failed to save charts")
      throw err
    }
  }

  const hasAlert = Boolean(config && !config.trackOnly && (config.amount ?? 0) > 0)
  const visibleReceipts = bucket
    ? receipts.filter((receipt) => {
        const date = effectiveDate(receipt)
        return date !== null && date >= bucket.start && date <= bucket.end
      })
    : receipts
  const earliestExpense = receipts.reduce<string | null>((earliest, receipt) => {
    const date = effectiveDate(receipt)
    return date && (!earliest || date < earliest) ? date : earliest
  }, null)
  const rangeStart =
    range === "all"
      ? (earliestExpense ?? isoDay(new Date()))
      : range
        ? range.from
        : (periodStart ?? isoDay(new Date())).split("T")[0]
  const rangeEnd = range && range !== "all" ? range.to : isoDay(new Date())
  const rangeCopy = isCustomActive
    ? "in this range"
    : isOwnPeriodDefault
      ? "in this period"
      : (activeSpanOption?.copy ?? "in this period")

  // On narrow screens the receipt takes over the whole page with its normal
  // mobile layout; closing it returns to the signal.
  if (openReceiptId && isNarrow) {
    return <ReceiptDetail key={openReceiptId} id={openReceiptId} onClose={closeReceipt} />
  }

  const sourceReceiptId = !isBudget ? monitor.source_receipt_id : null
  const shownReceiptId = openReceiptId

  return (
    <div className="flex h-dvh overflow-hidden bg-background">
      {shownReceiptId && (
        <aside className="h-full w-1/2 min-w-0 shrink-0 border-r">
          <ReceiptDetail key={shownReceiptId} id={shownReceiptId} embedded onClose={closeReceipt} />
        </aside>
      )}
    <main className="flex h-full min-w-0 flex-1 flex-col overflow-hidden bg-background">
      <div className="min-h-0 flex-1 overflow-y-auto">
        {/* Header - mirrors the receipt detail page: sticky, hairline border, back on the left */}
        <header className="sticky top-0 z-10 border-b bg-background pt-[env(safe-area-inset-top)]">
          <div className="mx-auto flex max-w-3xl items-center px-4 py-3">
            <NativeSlot id="signal.back" group="signal.header.leading" label="Back" symbol="chevron.left" onPress={() => navigate("/?tab=signals")}>
              <Button variant="ghost" size="icon" onClick={() => navigate("/?tab=signals")} aria-label="Back">
                <ArrowLeft className="size-4" />
              </Button>
            </NativeSlot>
            <h1 className="min-w-0 flex-1 truncate px-2 text-center text-sm font-medium text-foreground">
              {monitor.name}
            </h1>
            <NativeSlot id="signal.close" group="signal.header.trailing" label="Close" symbol="xmark" onPress={() => navigate("/?tab=signals")}>
              <Button variant="ghost" size="icon" onClick={() => navigate("/?tab=signals")} aria-label="Close">
                <X className="size-4" />
              </Button>
            </NativeSlot>
          </div>
        </header>

        {/* Content */}
        <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-6">
        {isBudget ? (
          <>
            {/* Spend alert - read-only card at the top; managed from the signal editor */}
            {hasAlert ? (
              <section className="rounded-xl border border-border bg-card p-4">
                <SpendAlertStrip config={config!} spent={native.spent} />
              </section>
            ) : (
              <button
                type="button"
                onClick={() => openEditor(true)}
                className="flex items-center gap-3 rounded-xl border border-dashed border-border bg-card p-4 text-left transition-colors hover:bg-muted/50"
              >
                <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted">
                  <Bell className="size-4 text-muted-foreground" />
                </div>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="text-sm font-medium text-foreground">Add spend alert</span>
                  <span className="text-xs text-muted-foreground">Get notified when spending passes a limit</span>
                </div>
                <Plus className="size-4 shrink-0 text-muted-foreground" />
              </button>
            )}

            {/* Charts + their time span control. The span drives every chart
                below it, and stays pinned under the page header while the
                charts scroll past. The span only affects this page, never the
                signal's saved recurring period. */}
            <div className="flex flex-col gap-4">
              <div ref={setRangeSentinel} aria-hidden className="relative top-2 -mb-px h-px" />
              <div className="sticky top-[calc(69px+env(safe-area-inset-top))] z-[5] -mt-2 bg-background py-2 sm:top-[calc(61px+env(safe-area-inset-top))]">
                <div
                  aria-hidden
                  className={`pointer-events-none absolute -inset-x-4 bottom-0 h-px bg-border transition-opacity ${
                    isRangeStuck ? "opacity-100" : "opacity-0"
                  }`}
                />
                <SegmentedControl
                  aria-label="Time span"
                  fullWidth
                  slotGroup="signal.span"
                  itemClassName="px-0"
                  options={spanOptions.map((option) => ({
                    value: option.id,
                    label: option.label,
                  }))}
                  value={isCustomActive ? "custom" : effectiveSpanId}
                  onChange={setSpanId}
                >
                  <NativeSlot
                    id="signal.span.custom"
                    group="signal.span"
                    order={spanOptions.length}
                    label="Custom date range"
                    symbol="calendar"
                    selected={isCustomActive}
                    outline={false}
                    onPress={() => setIsCustomPickerOpen(true)}
                  >
                    <button
                      type="button"
                      aria-label="Custom date range"
                      aria-pressed={isCustomActive}
                      onClick={() => setIsCustomPickerOpen(true)}
                      className={segmentedItemClassName(
                        isCustomActive,
                        "flex min-w-0 flex-1 items-center justify-center px-0",
                      )}
                    >
                      <CalendarRange className="size-4" />
                    </button>
                  </NativeSlot>
                  <DateRangePickerDialog
                    open={isCustomPickerOpen}
                    onOpenChange={setIsCustomPickerOpen}
                    value={displayedCustomRange}
                    onApply={(nextRange) => {
                      setCustomRange(nextRange)
                      setSpanId("custom")
                    }}
                    onClear={() => {
                      setCustomRange(undefined)
                      setSpanId(null)
                    }}
                  />
                </SegmentedControl>
              </div>

              {isSaving ? (
                <div className="flex flex-col gap-4" role="status" aria-label="Loading charts">
                  {Array.from({ length: Math.max(1, config!.charts?.length ?? 1) }, (_, index) => (
                    <div key={index} className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex flex-col gap-2">
                          <Skeleton className="h-3.5 w-20" />
                          <Skeleton className="h-7 w-28" />
                        </div>
                        <Skeleton className="size-7 rounded-md" />
                      </div>
                      <Skeleton className="h-40 w-full" />
                    </div>
                  ))}
                  <Skeleton className="h-11 w-full rounded-xl" />
                </div>
              ) : (
                <div className={isRangeLoading ? "opacity-60 transition-opacity" : "transition-opacity"}>
                  <TrackerCharts
                    key={monitor.id}
                    receipts={receipts}
                    config={config!}
                    rangeStart={rangeStart}
                    rangeEnd={rangeEnd}
                    rangeCopy={rangeCopy}
                    selectedKey={bucket?.key ?? null}
                    onSelectBucket={setBucket}
                    onChartsChange={handleChartsChange}
                  />
                </div>
              )}
            </div>

            {config ? (
              <ObjectiveReview
                monitorId={monitor.id}
                monitorName={monitor.name}
                receipts={visibleReceipts as ObjectiveReceipt[]}
                pendingJudgment={pendingJudgment}
                untaggedReceipts={untaggedReceipts}
                unclearItems={unclearItems}
                window={{ from: periodStart?.split("T")[0] ?? rangeStart, to: periodEnd?.split("T")[0] ?? rangeEnd }}
                ruleKey={JSON.stringify({ ...config, charts: undefined })}
                isLoading={isRangeLoading}
                openReceiptId={openReceiptId}
                onOpenReceipt={openReceipt}
                onChanged={() => revalidateMonitors()}
                headerExtra={
                  bucket ? (
                    <button
                      type="button"
                      onClick={() => setBucket(null)}
                      className="inline-flex h-7 min-w-0 items-center gap-1 rounded-full bg-muted pl-2.5 pr-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted/70"
                    >
                      <span className="truncate">{bucket.label}</span>
                      <X className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className="sr-only">Clear filter</span>
                    </button>
                  ) : null
                }
              />
            ) : null}
          </>
        ) : (
          dateConfig && (
            <>
              {sourceReceiptId && (
                <ExpenseSummary
                  key={sourceReceiptId}
                  id={sourceReceiptId}
                  onOpen={() => openReceipt(sourceReceiptId)}
                />
              )}
              <ReturnWindowCard config={dateConfig} />
              {sourceReceiptId && (
                <ReturnInstructions key={`return-${sourceReceiptId}`} receiptId={sourceReceiptId} />
              )}
              <SignalReferences references={dateConfig.references} />
            </>
          )
        )}
        <p className="pt-2 text-center text-xs leading-relaxed text-muted-foreground">
          AI can make mistakes. Not legal, business, or tax advice.
        </p>
        </div>
      </div>

      {/* Footer - real flex child, so it's confined to this column even when the assistant rail is open */}
      <div ref={footerRef} className="shrink-0 border-t bg-background pb-[env(safe-area-inset-bottom)] md:pb-0">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3">
          <NativeSlot
            id="signal.delete"
            group="signal.footer.leading"
            label="Delete signal"
            symbol="trash"
            disabled={isBusy}
            onPress={() => setShowDeleteDialog(true)}
          >
            <Button
              variant="trash"
              size="icon"
              onClick={() => setShowDeleteDialog(true)}
              disabled={isBusy}
              title="Delete signal"
            >
              <Trash2 className="size-4" />
            </Button>
          </NativeSlot>
          <div className="flex items-center gap-2">
            <NativeSlot
              id="signal.askAI"
              group="signal.footer.trailing"
              order={0}
              label="Ask AI"
              symbol="sparkles"
              disabled={isBusy}
              onPress={openAssistant}
            >
              <Button
                variant="ghost"
                className="gap-1.5 bg-muted/50"
                onClick={openAssistant}
                disabled={isBusy}
                title="Ask the assistant"
              >
                <Sparkles className="size-4" />
                Ask AI
              </Button>
            </NativeSlot>
            <NativeSlot
              id="signal.edit"
              group="signal.footer.trailing"
              order={1}
              label="Edit signal"
              symbol="pencil"
              prominent
              disabled={isBusy}
              onPress={() => openEditor(false)}
            >
              <Button
                variant="ghost"
                size="icon"
                className="bg-muted/50"
                onClick={() => openEditor(false)}
                disabled={isBusy}
                title="Edit signal"
              >
                <PenLine className="size-4" />
                <span className="sr-only">Edit signal</span>
              </Button>
            </NativeSlot>
          </div>
        </div>
      </div>

      {/* Manual signal editor */}
      <ManualSignalEditor
        open={showEditDialog}
        onOpenChange={setShowEditDialog}
        mode="edit"
        focusAmount={focusAmount}
        monitor={monitor}
        onSaved={() => revalidateMonitors()}
      />

      {/* Delete Confirmation */}
      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Signal?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently remove &quot;{monitor.name}&quot;. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isBusy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={isBusy}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isBusy ? <Spinner className="mr-2 size-4" /> : null}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
    </div>
  )
}
