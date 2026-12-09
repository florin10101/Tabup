"use client"

/**
 * Read-only view of a budget signal's spend alert: the threshold and progress
 * against it. Always reflects the signal's own recurring period (never the
 * page's temporary 1W/1M/6M/1Y span). Adding, editing or removing the alert
 * happens in the signal editor.
 */

import { Bell } from "lucide-react"
import { Progress } from "@/components/ui/progress"
import type { BudgetMonitorConfig, BudgetPeriod } from "@/lib/monitors/types"

function periodNoun(period: BudgetPeriod): string {
  return period === "weekly" ? "week" : period === "annual" ? "year" : "month"
}

export function SpendAlertStrip({
  config,
  spent,
}: {
  config: BudgetMonitorConfig
  /** Spend for the signal's own recurring period. */
  spent: number
}) {
  const progressPct = Math.min(100, Math.round((spent / (config.amount || 1)) * 100))
  const isOver = spent > config.amount
  const noun = periodNoun(config.period)

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Bell className="size-4 shrink-0 text-muted-foreground" />
        <span className="truncate text-sm font-medium text-foreground">
          Alert at ${config.amount.toFixed(0)} / {noun}
        </span>
        {isOver && (
          <span className="shrink-0 rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive">
            Over
          </span>
        )}
      </div>
      <Progress value={progressPct} className={isOver ? "[&>div]:bg-destructive" : undefined} />
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span className="tabular-nums">
          ${spent.toFixed(2)} this {noun}
        </span>
        <span className="tabular-nums">
          {isOver ? `$${(spent - config.amount).toFixed(2)} over` : `$${(config.amount - spent).toFixed(2)} left`}
        </span>
      </div>
    </div>
  )
}
