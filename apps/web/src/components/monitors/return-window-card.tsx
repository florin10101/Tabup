"use client"

import { CalendarClock, Undo2 } from "lucide-react"
import { cn } from "@/lib/utils"
import type { DateMonitorConfig } from "@/lib/monitors/types"

interface ReturnWindowCardProps {
  config: DateMonitorConfig
}

const DAY_MS = 86400000

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

function parseDay(value: string): Date {
  return new Date(`${value.split("T")[0]}T00:00:00`)
}

function formatShortDate(date: Date): string {
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" })
}

type WindowState = "open" | "closing" | "today" | "closed"

function windowState(daysLeft: number): WindowState {
  if (daysLeft < 0) return "closed"
  if (daysLeft === 0) return "today"
  if (daysLeft <= 3) return "closing"
  return "open"
}

const STATE_COPY: Record<WindowState, { badge: string | null; badgeTone: string }> = {
  open: { badge: null, badgeTone: "" },
  closing: { badge: "Closing soon", badgeTone: "bg-warning/15 text-warning" },
  today: { badge: "Last day", badgeTone: "bg-warning/15 text-warning" },
  closed: { badge: "Closed", badgeTone: "bg-destructive/10 text-destructive" },
}

export function ReturnWindowCard({ config }: ReturnWindowCardProps) {
  const isReturn = /return/i.test(config.label)
  const due = parseDay(config.dueDate)
  const daysLeft = Math.round((startOfDay(due) - startOfDay(new Date())) / DAY_MS)
  const state = windowState(daysLeft)
  const copy = STATE_COPY[state]

  const absDays = Math.abs(daysLeft)
  const dayWord = absDays === 1 ? "day" : "days"
  const title = `${isReturn ? "Return by" : "Due"} ${formatShortDate(due)}`
  const remainingText =
    state === "closed" ? `Closed ${absDays} ${dayWord} ago` : state === "today" ? "Last day" : `${daysLeft} ${dayWord} left`

  const Icon = isReturn ? Undo2 : CalendarClock

  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-center gap-2">
        <Icon className="size-4 shrink-0 text-muted-foreground" />
        <span className="truncate text-sm font-medium text-foreground">{title}</span>
        {copy.badge && (
          <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium", copy.badgeTone)}>
            {copy.badge}
          </span>
        )}
        <span className="ml-auto shrink-0 text-xs tabular-nums text-muted-foreground">{remainingText}</span>
      </div>
    </section>
  )
}
