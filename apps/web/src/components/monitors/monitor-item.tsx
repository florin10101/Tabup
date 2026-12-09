"use client"

import { Sparkles, Repeat, Trash2, Tag, Store, Wallet, CalendarClock, type LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { HoverActionOverlay } from "@/components/ui/hover-action-overlay"
import { Progress } from "@/components/ui/progress"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { budgetChips } from "@/lib/monitors/engine"
import type { PendingSignal } from "@/lib/monitors/pending-signals"
import type { BudgetMonitorConfig, BudgetPeriod, MonitorRow } from "@/lib/monitors/types"

interface MonitorItemProps {
  monitor: MonitorRow
  onClick: (monitor: MonitorRow) => void
  onDeleteRequest: (monitor: MonitorRow) => void
  /** The signal is being saved; its numbers are about to change. */
  isUpdating?: boolean
}

function ValueSkeleton() {
  return (
    <div className="flex shrink-0 flex-col items-end gap-1.5" aria-hidden>
      <Skeleton className="h-5 w-12" />
      <Skeleton className="h-3 w-20" />
    </div>
  )
}

function periodUnitLabel(period: BudgetPeriod | null): string {
  if (period === "weekly") return "wk"
  if (period === "annual") return "yr"
  return "mo"
}

function periodTimeframeLabel(period: BudgetPeriod | null): string {
  if (period === "weekly") return "This week"
  if (period === "annual") return "This year"
  return "This month"
}

function formatDueDate(dueDate: string): string {
  const due = new Date(`${dueDate}T00:00:00`)
  if (Number.isNaN(due.getTime())) return dueDate
  return due.toLocaleDateString(undefined, { month: "short", day: "numeric" })
}

function daysLeftLabel(daysUntilDue: number): string {
  if (daysUntilDue < 0) {
    const days = Math.abs(daysUntilDue)
    return `${days} ${days === 1 ? "day" : "days"} overdue`
  }
  if (daysUntilDue === 0) return "Due today"
  return `${daysUntilDue} ${daysUntilDue === 1 ? "day" : "days"} left`
}

function monitorIcon(monitor: MonitorRow): LucideIcon {
  if (monitor.type === "date") return CalendarClock
  const config = monitor.config as BudgetMonitorConfig
  const chips = budgetChips(config)
  const hasLiteral = chips.some((c) => c.kind === "literal")
  const hasSemantic = chips.some((c) => c.kind === "semantic")
  if (hasSemantic) return Tag
  if (hasLiteral) return Store
  return Wallet
}

/**
 * Placeholder for a signal that is still being created. Same shell as a real
 * card so the list does not jump when the saved signal replaces it.
 */
export function PendingMonitorItem({ signal }: { signal: PendingSignal }) {
  const Icon = monitorIcon({ type: signal.type, config: signal.config } as unknown as MonitorRow)
  const hasProgress = signal.type === "budget" && !(signal.config as { trackOnly?: boolean }).trackOnly

  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={`Creating ${signal.name}`}
      className="relative flex flex-col gap-2 rounded-2xl border bg-card p-3.5 text-left"
    >
      <div className="flex items-center gap-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <Icon className="size-4" />
        </div>
        <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span className="truncate font-medium text-foreground">{signal.name}</span>
            <span className="flex shrink-0 items-center gap-1 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
              <Spinner className="size-2.5" />
              Setting up
            </span>
          </div>
          <ValueSkeleton />
        </div>
      </div>
      {hasProgress && <Skeleton className="ml-12 h-1.5 rounded-full" />}
    </div>
  )
}

export function MonitorItem({ monitor, onClick, onDeleteRequest, isUpdating = false }: MonitorItemProps) {
  const isCompleted = monitor.status === "completed"

  const summary = monitor.status_summary
  const showsBudgetValue = summary?.kind === "budget" && summary.amount != null
  const showsDueDate = summary?.kind === "date" && summary.daysUntilDue != null
  const Icon = monitorIcon(monitor)
  // The model is still deciding which receipts belong, so the number is not final and must not read as $0.
  const isReviewing = Boolean(summary?.isReviewing) && !isCompleted
  const isBusy = isUpdating || isReviewing

  return (
    <div
      role="button"
      tabIndex={0}
      aria-busy={isBusy}
      onClick={() => onClick(monitor)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault()
          onClick(monitor)
        }
      }}
      className="group relative flex cursor-pointer flex-col gap-2 rounded-2xl border bg-card p-3.5 text-left transition-colors hover:bg-muted/50"
    >
      <div className="flex items-center gap-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <Icon className="size-4" />
        </div>

        <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <span className="truncate font-medium text-foreground">{monitor.name}</span>
            {monitor.created_by === "ai" && (
              <Sparkles className="size-3 shrink-0 text-muted-foreground" aria-label="Created by assistant" />
            )}
            {summary?.isRecurring && (
              <span className="flex shrink-0 items-center gap-0.5 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                <Repeat className="size-2.5" />
                {summary.recurrenceCadence === "annual" ? "Annually" : "Monthly"}
              </span>
            )}
            {summary?.isTrackOnly && (
              <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                Tracking
              </span>
            )}
            {isBusy && (
              <span className="flex shrink-0 items-center gap-1 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                <Spinner className="size-2.5" />
                {isUpdating ? "Updating" : "Reviewing receipts"}
              </span>
            )}
          </div>

          {isBusy && !isCompleted && (showsBudgetValue || showsDueDate) && <ValueSkeleton />}

          {!isCompleted && !isBusy && showsBudgetValue && summary?.amount != null && (
            <div className="flex shrink-0 flex-col items-end gap-0.5">
              <span
                className={cn(
                  "text-lg font-semibold tabular-nums leading-none",
                  (summary.progressPct ?? 0) >= 100 ? "text-destructive" : "text-foreground",
                )}
              >
                ${(summary.spent ?? 0).toFixed(0)}
              </span>
              <span className="text-xs leading-none text-muted-foreground">
                {summary.isTrackOnly
                  ? periodTimeframeLabel(summary.period)
                  : `of $${summary.amount.toFixed(0)} / ${periodUnitLabel(summary.period)}`}
              </span>
            </div>
          )}

          {!isCompleted && !isBusy && showsDueDate && summary?.daysUntilDue != null && (
            <div className="flex shrink-0 flex-col items-end gap-0.5">
              <span className="text-lg font-semibold leading-none text-foreground">
                {summary.dueDate ? formatDueDate(summary.dueDate) : "-"}
              </span>
              <span
                className={cn(
                  "text-xs leading-none",
                  summary.isOverdue
                    ? "text-destructive"
                    : summary.daysUntilDue <= 3
                      ? "text-warning"
                      : "text-muted-foreground",
                )}
              >
                {daysLeftLabel(summary.daysUntilDue)}
              </span>
            </div>
          )}
        </div>
      </div>

      {isCompleted ? (
        <span className="pl-12 text-xs text-muted-foreground">Completed</span>
      ) : (
        showsBudgetValue &&
        summary?.amount != null &&
        !summary.isTrackOnly && (
          <div className="pl-12">
            {isBusy ? (
              <Skeleton className="h-1.5 rounded-full" />
            ) : (
              <Progress
                value={Math.min(100, summary.progressPct ?? 0)}
                className={cn("h-1.5", (summary.progressPct ?? 0) >= 100 ? "[&>div]:bg-destructive" : undefined)}
              />
            )}
          </div>
        )
      )}

      {/* Delete button - hidden on mobile, overlaid over the row on hover on
          desktop so the row stays full width at rest instead of reserving
          space for it. */}
      <HoverActionOverlay className="w-16">
        <Button
          variant="trash"
          size="icon"
          onClick={(e) => {
            e.stopPropagation()
            onDeleteRequest(monitor)
          }}
          className="size-7 shrink-0"
          aria-label="Delete signal"
        >
          <Trash2 className="size-3.5" />
        </Button>
      </HoverActionOverlay>
    </div>
  )
}
