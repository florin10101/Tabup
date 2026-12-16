"use client"

/**
 * Compact monitor card for assistant chat.
 */

import { Link } from "react-router-dom"
import { CalendarClock, Repeat, Sparkles, Wallet } from "lucide-react"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { useAssistantContext } from "@/lib/assistant/assistant-provider"
import { useMonitors } from "@/lib/monitors/use-monitors"
import { cn } from "@/lib/utils"
import type { MonitorRow } from "@/lib/monitors/types"

function dueLabel(daysUntilDue: number): string {
  if (daysUntilDue < 0) return `${Math.abs(daysUntilDue)}d overdue`
  if (daysUntilDue === 0) return "Due today"
  if (daysUntilDue === 1) return "Due tomorrow"
  return `Due in ${daysUntilDue}d`
}

function MonitorCardSingle({ monitor }: { monitor: MonitorRow }) {
  const { monitors } = useMonitors(true)
  const liveMonitor = monitors.find((m) => m.id === monitor.id) ?? monitor
  const summary = liveMonitor.status_summary
  const isReviewing = Boolean(summary?.isReviewing) && liveMonitor.status !== "completed"
  const { assistant } = useAssistantContext()

  return (
    <Link
      to={`/signals/${liveMonitor.id}`}
      onClick={() => {
        if (typeof window !== "undefined" && window.matchMedia("(max-width: 768px)").matches) {
          assistant.changeOpen(false)
        }
      }}
      aria-busy={isReviewing}
      className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3 transition-colors hover:bg-muted/40 hover:border-muted-foreground/30"
    >
      <div className="flex items-center gap-2">
        <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted">
          {liveMonitor.type === "budget" ? (
            <Wallet className="size-3.5 text-muted-foreground" />
          ) : (
            <CalendarClock className="size-3.5 text-muted-foreground" />
          )}
        </div>
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{liveMonitor.name}</span>
        {isReviewing ? (
          <span className="flex shrink-0 items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
            <Spinner className="size-2.5" />
            Reviewing receipts
          </span>
        ) : (
          <>
            {liveMonitor.created_by === "ai" && (
              <Sparkles className="size-3 shrink-0 text-muted-foreground" aria-label="Created by assistant" />
            )}
            {summary?.isRecurring && (
              <span className="flex shrink-0 items-center gap-0.5 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                <Repeat className="size-2.5" />
                {summary.recurrenceCadence === "annual" ? "Annually" : "Monthly"}
              </span>
            )}
          </>
        )}
      </div>

      {isReviewing && (
        <div className="flex items-center gap-2 pl-9" aria-hidden>
          <Skeleton className="h-1.5 flex-1 rounded-full" />
          <Skeleton className="h-3 w-12 rounded-full" />
        </div>
      )}

      {!isReviewing && summary?.kind === "budget" && !summary.isTrackOnly && summary.amount != null && (
        <div className="flex items-center gap-2 pl-9">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
            <div
              className={cn(
                "h-full rounded-full transition-all",
                (summary.progressPct ?? 0) >= 100 ? "bg-destructive" : "bg-primary",
              )}
              style={{ width: `${Math.min(100, summary.progressPct ?? 0)}%` }}
            />
          </div>
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
            ${(summary.spent ?? 0).toFixed(0)} / ${summary.amount.toFixed(0)}
          </span>
        </div>
      )}

      {!isReviewing && summary?.kind === "budget" && summary.isTrackOnly && (
        <div className="flex items-center gap-2 pl-9">
          <span className="text-xs text-muted-foreground">
            ${(summary.spent ?? 0).toFixed(0)} tracked{" "}
            {summary.period === "weekly" ? "this week" : summary.period === "annual" ? "this year" : "this month"}
          </span>
        </div>
      )}

      {!isReviewing && summary?.kind === "date" && summary.daysUntilDue != null && (
        <div className="flex items-center gap-2 pl-9">
          <span
            className={cn(
              "shrink-0 rounded-full px-2 py-0.5 text-xs font-medium",
              summary.isOverdue
                ? "bg-destructive/10 text-destructive"
                : summary.daysUntilDue <= 3
                  ? "bg-warning/15 text-warning"
                  : "bg-muted text-muted-foreground",
            )}
          >
            {dueLabel(summary.daysUntilDue)}
          </span>
          {summary.dueDate && <span className="text-xs text-muted-foreground">{summary.dueDate}</span>}
        </div>
      )}
    </Link>
  )
}

export function MonitorCard({ monitor }: { monitor: MonitorRow }) {
  return <MonitorCardSingle monitor={monitor} />
}

export function MonitorCardList({ monitors, title }: { monitors: MonitorRow[]; title?: string }) {
  if (monitors.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border p-3 text-center text-xs text-muted-foreground">
        No signals set up yet.
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      {title && <span className="text-xs font-medium text-muted-foreground">{title}</span>}
      {monitors.map((monitor) => (
        <MonitorCardSingle key={monitor.id} monitor={monitor} />
      ))}
    </div>
  )
}
