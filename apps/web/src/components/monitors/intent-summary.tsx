"use client"

/**
 * Shared block-form editor for a monitor "intent" - the structured draft of
 * a budget signal or date reminder. Fields are laid out as standard
 * labeled inputs/selects, in the order a user would naturally decide them
 * (what to track → how much/when → name), with later fields appearing only
 * once earlier choices make them relevant.
 *
 * Used by the in-chat signal draft card (the assistant proposes a draft the
 * user confirms) and the manual signal editor. The helpers
 * (monitorToIntent / buildMonitorInput) keep the intent shape and the
 * persisted config in sync.
 */

import { useEffect, useRef, useState, type ReactNode } from "react"
import { format } from "date-fns"
import { CalendarIcon } from "lucide-react"
import { DatePickerDialog } from "@/components/ui/date-picker-dialog"
import { Input, inputClassName } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { SignalKeywordInput } from "@/components/monitors/signal-keyword-input"
import type { BudgetIntent, DateIntent, MonitorIntent } from "@/lib/monitors/parse-schema"

export function IntentSummary({
  intent,
  onChange,
  highlightAmount = false,
}: {
  intent: MonitorIntent
  onChange: (intent: MonitorIntent) => void
  /** Focus and select the spend limit input once it is shown. */
  highlightAmount?: boolean
}) {
  if (intent.kind === "budget") {
    return (
      <BudgetSummary
        intent={intent}
        onChange={onChange as (i: BudgetIntent) => void}
        highlightAmount={highlightAmount}
      />
    )
  }
  return <DateSummary intent={intent} onChange={onChange as (i: DateIntent) => void} />
}

function Field({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={htmlFor} className="font-normal text-muted-foreground">
        {label}
      </Label>
      {children}
    </div>
  )
}

function BudgetSummary({
  intent,
  onChange,
  highlightAmount,
}: {
  intent: BudgetIntent
  onChange: (i: BudgetIntent) => void
  highlightAmount: boolean
}) {
  const amountRef = useRef<HTMLInputElement>(null)
  const hasHighlighted = useRef(false)
  const [isHighlighted, setIsHighlighted] = useState(false)
  const included = intent.matchValues.filter((chip) => !chip.exclude)
  const excluded = intent.matchValues.filter((chip) => chip.exclude)
  const currentYear = new Date().getFullYear()
  const years = Array.from({ length: 6 }, (_, index) => currentYear - index)
  if (intent.taxYear && !years.includes(intent.taxYear)) years.push(intent.taxYear)

  // Runs once per open, as soon as the limit input exists. The delay lets the
  // dialog finish its own focus handling and open animation first.
  useEffect(() => {
    if (!highlightAmount || hasHighlighted.current || intent.trackOnly) return
    hasHighlighted.current = true
    setIsHighlighted(true)
    const focusTimer = window.setTimeout(() => {
      amountRef.current?.focus()
      amountRef.current?.select()
    }, 200)
    const ringTimer = window.setTimeout(() => setIsHighlighted(false), 2000)
    return () => {
      window.clearTimeout(focusTimer)
      window.clearTimeout(ringTimer)
    }
  }, [highlightAmount, intent.trackOnly])

  return (
    <div className="flex flex-col gap-4">
      <Field label="Name" htmlFor="signal-name">
        <Input
          id="signal-name"
          value={intent.name}
          onChange={(e) => onChange({ ...intent, name: e.target.value })}
          placeholder="e.g. Grocery budget"
        />
      </Field>

      <Field label="Track" htmlFor="signal-objective">
        <Textarea
          id="signal-objective"
          rows={2}
          maxLength={500}
          value={intent.objective ?? ""}
          onChange={(event) => onChange({ ...intent, objective: event.target.value })}
          placeholder="e.g. home repairs to my rental property"
        />
      </Field>

      <Field label="Only include">
        <SignalKeywordInput
          chips={included}
          onChange={(next) => onChange({ ...intent, matchValues: [...next, ...excluded] })}
          placeholder="e.g. groceries, Home Depot, fish…"
          emptyHint={null}
        />
      </Field>

      <Field label="Leave out">
        <SignalKeywordInput
          exclude
          chips={excluded}
          onChange={(next) => onChange({ ...intent, matchValues: [...included, ...next] })}
          placeholder="e.g. alcohol, gas…"
          emptyHint={null}
        />
      </Field>

      <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
        <div className="flex flex-col">
          <span className="text-sm font-medium text-foreground">Spend alert</span>
          <span className="text-xs text-muted-foreground">Notify me over a limit</span>
        </div>
        <Switch
          aria-label="Spend alert"
          checked={!intent.trackOnly}
          onCheckedChange={(checked) =>
            onChange({
              ...intent,
              trackOnly: !checked,
              amount: checked && !(intent.amount > 0) ? 100 : intent.amount,
            })
          }
        />
      </div>

      <div className="flex flex-col gap-4">
        {!intent.trackOnly && (
          <Field label="Spend limit" htmlFor="signal-amount">
            <div className="relative">
              <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">
                $
              </span>
              <Input
                id="signal-amount"
                ref={amountRef}
                type="number"
                inputMode="decimal"
                min={0}
                className={`pl-6 transition-shadow ${isHighlighted ? "border-ring ring-[3px] ring-ring/50" : ""}`}
                value={intent.amount === 0 ? "" : String(intent.amount)}
                onChange={(e) => onChange({ ...intent, amount: Number.parseFloat(e.target.value) || 0 })}
                placeholder="100"
              />
            </div>
          </Field>
        )}
        <Field label="Period">
          <Select
            value={intent.taxYear ? "specific" : intent.period}
            onValueChange={(v) => v === "specific"
              ? onChange({ ...intent, taxYear: intent.taxYear ?? currentYear })
              : onChange({ ...intent, period: v as BudgetIntent["period"], taxYear: null })}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="weekly">Week</SelectItem>
              <SelectItem value="monthly">Month</SelectItem>
              <SelectItem value="annual">Year</SelectItem>
              <SelectItem value="specific">A specific year</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        {intent.taxYear && (
          <Field label="Year">
            <Select value={String(intent.taxYear)} onValueChange={(value) => onChange({ ...intent, taxYear: Number(value) })}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {years.map((year) => <SelectItem key={year} value={String(year)}>{year}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
        )}
      </div>

    </div>
  )
}

function DateSummary({ intent, onChange }: { intent: DateIntent; onChange: (i: DateIntent) => void }) {
  const [open, setOpen] = useState(false)
  const parsed = intent.dueDate ? new Date(`${intent.dueDate}T00:00:00`) : undefined
  const dueDate = parsed && !Number.isNaN(parsed.getTime()) ? parsed : undefined
  return (
    <div className="flex flex-col gap-4">
      <Field label="Reminder Name" htmlFor="signal-name">
        <Input
          id="signal-name"
          value={intent.name}
          onChange={(e) => onChange({ ...intent, name: e.target.value })}
          placeholder="e.g. Car insurance"
        />
      </Field>

      <Field label="Due date" htmlFor="signal-due-date">
        <button id="signal-due-date" type="button" onClick={() => setOpen(true)}
          className={cn(inputClassName, "flex items-center gap-2 text-left")}>
          <CalendarIcon className="size-4 shrink-0 text-muted-foreground" />
          <span className={dueDate ? "text-foreground" : "text-muted-foreground"}>
            {dueDate ? format(dueDate, "MMM d, yyyy") : "Select date"}
          </span>
        </button>
        <DatePickerDialog open={open} onOpenChange={setOpen} title="Due Date" value={dueDate}
          onApply={(date) => onChange({ ...intent, dueDate: format(date, "yyyy-MM-dd") })} />
      </Field>
      <div>
        <Field label="Remind me before" htmlFor="signal-days-before">
          <div className="relative">
            <Input
              id="signal-days-before"
              type="number"
              inputMode="numeric"
              min={0}
              max={60}
              className="pr-12"
              value={String(intent.reminderDaysBefore)}
              onChange={(e) =>
                onChange({ ...intent, reminderDaysBefore: Number.parseInt(e.target.value, 10) || 0 })
              }
            />
            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground">
              days
            </span>
          </div>
        </Field>
      </div>

      <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
        <div className="flex flex-col">
          <span className="text-sm font-medium text-foreground">Repeats</span>
          <span className="text-xs text-muted-foreground">For subscriptions, rent, or other recurring bills</span>
        </div>
        <Switch
          checked={Boolean(intent.recurring)}
          onCheckedChange={(checked) => onChange({ ...intent, recurring: checked, cadence: intent.cadence ?? "monthly" })}
        />
      </div>

      {intent.recurring && (
        <Field label="Repeat every">
          <Select
            value={intent.cadence ?? "monthly"}
            onValueChange={(v) => onChange({ ...intent, cadence: v as DateIntent["cadence"] })}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="monthly">Month</SelectItem>
              <SelectItem value="annual">Year</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      )}
    </div>
  )
}
