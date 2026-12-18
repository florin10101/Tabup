"use client"

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { toast } from "sonner"
import { ChevronDown, Download, Plus, RotateCcw, X } from "lucide-react"
import { AddReceiptsDialog } from "@/components/monitors/add-receipts-dialog"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { NativeSlot } from "@/components/native/native-slot"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { buildCsv, csvFilename, downloadCsv } from "@/lib/monitors/csv"
import { effectiveDate } from "@/lib/monitors/engine"
import {
  backfillTagsRequest,
  judgeMonitorRequest,
  reviewMatchesRequest,
  type ObjectiveReceipt,
} from "@/lib/monitors/use-monitors"
import type { MatchStatus, SignalMatch } from "@/lib/monitors/types"

function readSafeAreaTop() {
  const probe = document.createElement('div')
  probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;height:env(safe-area-inset-top)'
  document.documentElement.appendChild(probe)
  const height = probe.getBoundingClientRect().height
  probe.remove()
  return height
}

interface ReviewRow {
  match: SignalMatch
  receipt: ObjectiveReceipt
  status: MatchStatus
}

interface StatusOverride {
  from: MatchStatus
  to: MatchStatus
}

interface ObjectiveReviewProps {
  monitorId: string
  monitorName: string
  receipts: ObjectiveReceipt[]
  /** Expenses in the window whose matches still need to be computed. */
  pendingJudgment: number
  /** Expenses in the window whose items have no purpose tags yet. */
  untaggedReceipts: number
  /** Kept for API compatibility; whole-receipt judging no longer surfaces unclear items. */
  unclearItems?: number
  /** The date window being reviewed; judging covers exactly this span. */
  window: { from: string | null; to: string | null }
  /** Changes whenever the signal's rule changes, so judging restarts after an edit. */
  ruleKey: string
  isLoading: boolean
  openReceiptId: string | null
  onOpenReceipt: (receiptId: string) => void
  /** Re-fetches the signal after judging progress or a review decision. */
  onChanged: () => void
  /** Extra controls shown beside the download button, e.g. the chart bucket chip. */
  headerExtra?: ReactNode
}

function formatDate(value: string | null): string {
  if (!value) return "—"
  return new Date(`${value.split("T")[0]}T00:00:00`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  })
}

function formatMoney(amount: number): string {
  return `${amount < 0 ? "-" : ""}$${Math.abs(amount).toFixed(2)}`
}

function byNewest(a: ReviewRow, b: ReviewRow): number {
  return (effectiveDate(b.receipt) ?? "").localeCompare(effectiveDate(a.receipt) ?? "")
}

function rowTitle(row: ReviewRow): string {
  return row.match.item_name || row.receipt.vendor_name || "Unknown vendor"
}

interface MatchRowProps {
  row: ReviewRow
  busy: boolean
  isOpen: boolean
  onOpen: () => void
  onSetStatus: (status: MatchStatus) => void
}

function MatchRow({ row, busy, isOpen, onOpen, onSetStatus }: MatchRowProps) {
  const { match, receipt, status } = row
  const title = rowTitle(row)
  const subtitle = [match.item_name ? receipt.vendor_name : null, formatDate(effectiveDate(receipt))]
    .filter(Boolean)
    .join(" · ")

  const details = (
    <button
      type="button"
      onClick={onOpen}
      className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-3 text-left"
    >
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium text-foreground">{title}</span>
        <span className="block truncate text-xs text-muted-foreground">{subtitle}</span>
        {match.verdict === "maybe" && match.reason && (
          <span className="mt-1 block text-xs leading-snug text-muted-foreground">
            <span className="mr-1.5 rounded-full border border-border px-1.5 py-px text-[11px] font-medium text-foreground">
              Maybe
            </span>
            {match.reason}
          </span>
        )}
      </span>
      <span
        className={`shrink-0 text-sm tabular-nums ${match.amount < 0 ? "text-success" : "text-foreground"}`}
      >
        {formatMoney(match.amount)}
      </span>
    </button>
  )

  const isRemoved = status === "dismissed"

  return (
    <li
      className={`flex items-center gap-1 px-4 py-3 transition-colors ${isOpen ? "bg-muted/60" : "hover:bg-muted/40"} ${isRemoved ? "opacity-60" : ""}`}
    >
      {details}
      <Button
        variant="ghost"
        size="icon"
        className="-mr-3 size-10 shrink-0"
        disabled={busy}
        onClick={() => onSetStatus(isRemoved ? "pending" : "dismissed")}
        aria-label={isRemoved ? `Add ${title} back` : `Remove ${title}`}
        title={isRemoved ? "Add back" : "Remove"}
      >
        {isRemoved ? <RotateCcw className="size-4" /> : <X className="size-4" />}
      </Button>
    </li>
  )
}

type ReviewView = "items" | "receipts"

const VIEW_OPTIONS: { id: ReviewView; label: string }[] = [
  { id: "receipts", label: "Receipts" },
  { id: "items", label: "Items" },
]

interface ReceiptGroup {
  receipt: ObjectiveReceipt
  rows: ReviewRow[]
  total: number
}

/** Groups rows by receipt, keeping the order of the first row of each receipt. */
function groupByReceipt(rows: ReviewRow[]): ReceiptGroup[] {
  const groups = new Map<string, ReceiptGroup>()
  for (const row of rows) {
    const group = groups.get(row.receipt.id)
    if (group) {
      group.rows.push(row)
      group.total += row.match.amount
    } else {
      groups.set(row.receipt.id, { receipt: row.receipt, rows: [row], total: row.match.amount })
    }
  }
  return [...groups.values()]
}

interface ReceiptRowProps {
  group: ReceiptGroup
  removed: boolean
  busy: boolean
  isOpen: boolean
  onOpen: () => void
  onSetStatus: (status: MatchStatus) => void
}

function ReceiptRow({ group, removed, busy, isOpen, onOpen, onSetStatus }: ReceiptRowProps) {
  const { receipt, rows, total } = group
  const title = receipt.vendor_name || "Unknown vendor"
  const itemNames = rows.map((row) => row.match.item_name).filter(Boolean)
  const subtitle = [formatDate(effectiveDate(receipt)), `${rows.length} ${rows.length === 1 ? "item" : "items"}`].join(" · ")

  return (
    <li
      className={`flex items-center gap-1 px-4 py-3 transition-colors ${isOpen ? "bg-muted/60" : "hover:bg-muted/40"} ${removed ? "opacity-60" : ""}`}
    >
      <button
        type="button"
        onClick={onOpen}
        className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-3 text-left"
      >
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium text-foreground">{title}</span>
          <span className="block truncate text-xs text-muted-foreground">{subtitle}</span>
          {itemNames.length > 0 && (
            <span className="mt-1 block truncate text-xs text-muted-foreground">{itemNames.join(", ")}</span>
          )}
        </span>
        <span className={`shrink-0 text-sm tabular-nums ${total < 0 ? "text-success" : "text-foreground"}`}>
          {formatMoney(total)}
        </span>
      </button>
      <Button
        variant="ghost"
        size="icon"
        className="-mr-3 size-10 shrink-0"
        disabled={busy}
        onClick={() => onSetStatus(removed ? "pending" : "dismissed")}
        aria-label={removed ? `Add ${title} back` : `Remove ${title}`}
        title={removed ? "Add back" : "Remove"}
      >
        {removed ? <RotateCcw className="size-4" /> : <X className="size-4" />}
      </Button>
    </li>
  )
}

export function ObjectiveReview({
  monitorId,
  monitorName,
  receipts,
  pendingJudgment,
  untaggedReceipts,
  window: judgeWindow,
  ruleKey,
  isLoading,
  openReceiptId,
  onOpenReceipt,
  onChanged,
  headerExtra,
}: ObjectiveReviewProps) {
  const [overrides, setOverrides] = useState<Record<string, StatusOverride>>({})
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set())
  const [showDismissed, setShowDismissed] = useState(false)
  const [view, setView] = useState<ReviewView>("receipts")
  const [progress, setProgress] = useState<{ phase: "tagging" | "matching"; done: number; total: number } | null>(null)
  const [stalled, setStalled] = useState(false)
  const [retryKey, setRetryKey] = useState(0)
  const [addOpen, setAddOpen] = useState(false)

  // Same pin-under-the-page-header behavior as the charts' time span bar: a
  // zero-height sentinel tells us when the heading has stuck, so its hairline
  // can fade in. The page header is 61px from `sm` up, 69px on mobile.
  const [headingSentinel, setHeadingSentinel] = useState<HTMLDivElement | null>(null)
  const [isHeadingStuck, setIsHeadingStuck] = useState(false)
  useEffect(() => {
    if (!headingSentinel) return
    const safeTop = readSafeAreaTop()
    const headerHeight = (window.matchMedia("(min-width: 640px)").matches ? 61 : 69) + safeTop
    const threshold = headerHeight + 7
    const observer = new IntersectionObserver(
      ([entry]) => setIsHeadingStuck(!entry.isIntersecting && entry.boundingClientRect.top < threshold),
      { rootMargin: `-${threshold}px 0px 0px 0px`, threshold: 0 },
    )
    observer.observe(headingSentinel)
    return () => observer.disconnect()
  }, [headingSentinel])

  // The loop must not restart on every refresh, only when there is work to do,
  // the window or rule changes, or the user asks to retry.
  const needsWork = pendingJudgment > 0 || untaggedReceipts > 0
  const untaggedRef = useRef(untaggedReceipts)
  const pendingRef = useRef(pendingJudgment)
  const onChangedRef = useRef(onChanged)
  useEffect(() => {
    untaggedRef.current = untaggedReceipts
    pendingRef.current = pendingJudgment
    onChangedRef.current = onChanged
  })

  const { from, to } = judgeWindow
  useEffect(() => {
    if (!needsWork || isLoading) return
    let cancelled = false

    async function run() {
      setStalled(false)
      try {
        // Phase 1: tag older expenses once; the tags are saved on the receipt and reused by every signal.
        let untagged = untaggedRef.current
        if (untagged > 0 && from && to) {
          const total = untagged
          setProgress({ phase: "tagging", done: 0, total })
          while (untagged > 0 && !cancelled) {
            const result = await backfillTagsRequest({ from, to })
            if (cancelled) return
            untagged = result.remaining
            setProgress({ phase: "tagging", done: Math.max(0, total - untagged), total })
            if (result.tagged === 0 && untagged > 0) {
              setStalled(true)
              break
            }
          }
        }

        // Phase 2: the model reviews waiting expenses newest first; each batch shows up as soon as it is saved.
        if (cancelled) return
        const total = Math.max(1, pendingRef.current)
        setProgress({ phase: "matching", done: 0, total })
        let remaining = total
        while (remaining > 0 && !cancelled) {
          const result = await judgeMonitorRequest(monitorId, { from, to })
          if (cancelled) return
          remaining = result.remaining
          setProgress({ phase: "matching", done: Math.max(0, total - remaining), total })
          if (result.judged > 0) onChangedRef.current()
          if (result.judged === 0 && remaining > 0) {
            setStalled(true)
            break
          }
        }
      } catch (error) {
        if (cancelled) return
        setStalled(true)
        toast.error(error instanceof Error ? error.message : "Couldn't review your expenses")
      }
      if (cancelled) return
      setProgress(null)
      onChangedRef.current()
    }

    run()
    return () => {
      cancelled = true
    }
  }, [needsWork, isLoading, monitorId, from, to, ruleKey, retryKey])

  const rows = useMemo<ReviewRow[]>(() => {
    const list: ReviewRow[] = []
    for (const receipt of receipts) {
      for (const match of receipt.matches ?? []) {
        const override = overrides[match.id]
        const status = override && override.from === match.status ? override.to : match.status
        list.push({ match, receipt, status })
      }
    }
    return list
  }, [receipts, overrides])

  // Flagged items count unless the user removes them, whether or not they were ever confirmed.
  const { includedRows, removedRows } = useMemo(() => {
    const included: ReviewRow[] = []
    const removed: ReviewRow[] = []
    for (const row of rows) {
      if (row.status === "dismissed") {
        removed.push(row)
      } else {
        included.push(row)
      }
    }
    return {
      includedRows: included.sort(byNewest),
      removedRows: removed.sort(byNewest),
    }
  }, [rows])

  const viewOptions = VIEW_OPTIONS.map((option) => {
    const count =
      option.id === "items"
        ? includedRows.length
        : new Set(includedRows.map((row) => row.receipt.id)).size
    return {
      value: option.id,
      ariaLabel: `${option.label}, ${count}`,
      label: (
        <span className="inline-flex items-center gap-1.5">
          {option.label}
          <span
            className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-semibold tabular-nums transition-colors ${
              view === option.id
                ? "bg-foreground text-background"
                : "bg-foreground/10 text-muted-foreground"
            }`}
          >
            {count}
          </span>
        </span>
      ),
    }
  })

  async function setStatuses(targets: ReviewRow[], status: MatchStatus) {
    const ids = targets.map((row) => row.match.id)
    const previous = overrides
    setOverrides((current) => {
      const next = { ...current }
      for (const row of targets) next[row.match.id] = { from: row.match.status, to: status }
      return next
    })
    setBusyIds((current) => new Set([...current, ...ids]))
    try {
      // Keyword rows have no stored judgment to update, so they are saved by receipt and item.
      const isKeyword = targets.every((row) => row.match.input_hash === "keyword")
      await reviewMatchesRequest(
        monitorId,
        isKeyword
          ? {
              receipts: targets.map(({ match }) => ({
                receipt_id: match.receipt_id,
                item_key: match.item_key,
                item_name: match.item_name,
                amount: match.amount,
              })),
            }
          : { ids },
        status,
      )
      onChanged()
    } catch (error) {
      setOverrides((current) => {
        const next = { ...current }
        for (const id of ids) {
          if (previous[id]) next[id] = previous[id]
          else delete next[id]
        }
        return next
      })
      toast.error(error instanceof Error ? error.message : "Couldn't save your decision")
    } finally {
      setBusyIds((current) => {
        const next = new Set(current)
        for (const id of ids) next.delete(id)
        return next
      })
    }
  }

  function downloadIncluded() {
    const included = [...includedRows].sort((a, b) => -byNewest(a, b))
    downloadCsv(
      csvFilename(monitorName),
      buildCsv(
        ["Date", "Vendor", "Item", "Item paid", "Tags", "Group", "Receipt ID"],
        included.map(({ match, receipt }) => [
          effectiveDate(receipt) ?? "",
          receipt.vendor_name ?? "",
          match.item_name,
          match.amount.toFixed(2),
          (receipt.tags ?? []).join("; "),
          receipt.group_name ?? "",
          receipt.id,
        ]),
      ),
    )
  }

  function renderRows(list: ReviewRow[], removed: boolean) {
    return (
      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
        {view === "receipts"
          ? groupByReceipt(list).map((group) => (
              <ReceiptRow
                key={`${removed ? "removed" : "included"}-${group.receipt.id}`}
                group={group}
                removed={removed}
                busy={group.rows.some((row) => busyIds.has(row.match.id))}
                isOpen={group.receipt.id === openReceiptId}
                onOpen={() => onOpenReceipt(group.receipt.id)}
                onSetStatus={(status) => setStatuses(group.rows, status)}
              />
            ))
          : list.map((row) => (
              <MatchRow
                key={row.match.id}
                row={row}
                busy={busyIds.has(row.match.id)}
                isOpen={row.receipt.id === openReceiptId}
                onOpen={() => onOpenReceipt(row.receipt.id)}
                onSetStatus={(status) => setStatuses([row], status)}
              />
            ))}
      </ul>
    )
  }

  return (
    <section className="flex flex-col gap-4">
      <AddReceiptsDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        monitorId={monitorId}
        window={judgeWindow}
        existingIds={new Set(receipts.map((receipt) => receipt.id))}
        onAdded={onChanged}
      />
      <div ref={setHeadingSentinel} aria-hidden className="relative top-2 -mb-px h-px" />
      <div className="sticky top-[calc(69px+env(safe-area-inset-top))] z-[5] -mt-2 flex min-h-7 items-center justify-between gap-2 bg-background py-2 sm:top-[calc(61px+env(safe-area-inset-top))]">
        <div
          aria-hidden
          className={`pointer-events-none absolute -inset-x-4 bottom-0 h-px bg-border transition-opacity ${
            isHeadingStuck ? "opacity-100" : "opacity-0"
          }`}
        />
        <SegmentedControl
          options={viewOptions}
          value={view}
          onChange={setView}
          aria-label="View expenses by"
          slotGroup="signal.expenses.view"
          className="inline-flex w-auto shrink-0"
          itemClassName="flex-none"
        />
        <div className="flex min-w-0 items-center gap-1">
          {headerExtra}
          <NativeSlot
            id="signal.expenses.add"
            group="signal.expenses.header.trailing"
            order={0}
            label="Add expenses"
            symbol="plus"
            onPress={() => setAddOpen(true)}
          >
            <Button
              variant="ghost"
              size="icon"
              className="-my-1 shrink-0"
              onClick={() => setAddOpen(true)}
              aria-label="Add expenses"
              title="Add expenses"
            >
              <Plus className="size-4" />
            </Button>
          </NativeSlot>
          <NativeSlot
            id="signal.expenses.download"
            group="signal.expenses.header.trailing"
            order={1}
            label="Download items"
            symbol="arrow.down.circle"
            disabled={isLoading || includedRows.length === 0}
            onPress={downloadIncluded}
          >
            <Button
              variant="ghost"
              size="icon"
              className="-my-1 shrink-0"
              onClick={downloadIncluded}
              disabled={isLoading || includedRows.length === 0}
              aria-label="Download items"
              title="Download items"
            >
              <Download className="size-4" />
            </Button>
          </NativeSlot>
        </div>
      </div>

      {progress ? (
        <div
          className="flex items-center gap-2 rounded-xl bg-muted/50 px-3 py-2.5 text-sm text-muted-foreground"
          role="status"
          aria-live="polite"
        >
          <Spinner className="size-4" />
          <span>
            {progress.phase === "tagging"
              ? `Reading expense details… ${Math.min(progress.done, progress.total)} of ${progress.total}`
              : `Reviewing expenses… ${Math.min(progress.done, progress.total)} of ${progress.total}`}
          </span>
        </div>
      ) : stalled ? (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-muted/50 px-3 py-2.5 text-sm text-muted-foreground">
          <span>Some expenses couldn&apos;t be reviewed.</span>
          <Button variant="ghost" size="sm" onClick={() => setRetryKey((key) => key + 1)}>
            Try again
          </Button>
        </div>
      ) : null}

      {isLoading ? (
        <div
          className="flex flex-col divide-y divide-border overflow-hidden rounded-xl border border-border"
          role="status"
          aria-label="Loading expenses"
        >
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="flex items-center justify-between gap-4 px-4 py-3.5">
              <Skeleton className="h-4 w-28 max-w-40 flex-1" />
              <Skeleton className="h-4 w-16" />
            </div>
          ))}
        </div>
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border py-8 text-center text-sm text-muted-foreground">
          {progress ? "Looking through your expenses…" : "No matching expenses found yet."}
        </p>
      ) : (
        <>
          {includedRows.length > 0 ? (
            renderRows(includedRows, false)
          ) : (
            <p className="rounded-xl border border-dashed border-border py-6 text-center text-sm text-muted-foreground">
              Everything has been removed.
            </p>
          )}

          {removedRows.length > 0 && (
            <div className="flex flex-col gap-1">
              <button
                type="button"
                onClick={() => setShowDismissed((open) => !open)}
                aria-expanded={showDismissed}
                className="flex min-h-10 items-center gap-1 self-start text-xs font-medium uppercase tracking-wide text-muted-foreground transition-colors hover:text-foreground"
              >
                Removed <span className="tabular-nums">· {removedRows.length}</span>
                <ChevronDown className={`size-3.5 transition-transform ${showDismissed ? "rotate-180" : ""}`} />
              </button>
              {showDismissed && renderRows(removedRows, true)}
            </div>
          )}
        </>
      )}
    </section>
  )
}
