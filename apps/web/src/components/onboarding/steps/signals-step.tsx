import type { ReactNode } from "react"
import { ArrowUpRight, Eye, Footprints, Undo2, Wallet } from "lucide-react"
import { StepHeading } from "@/components/onboarding/step-heading"

const WEEKLY_GROCERIES = [
  { week: "W1", height: 55 },
  { week: "W2", height: 78 },
  { week: "W3", height: 62 },
  { week: "W4", height: 100 },
]

const BUDGET_NOTCHES = [
  { label: "Start", position: "0%" },
  { label: "80% alert", position: "80%" },
]

interface SignalCardProps {
  icon: typeof Wallet
  title: string
  kind: string
  delay: number
  children: ReactNode
}

function SignalCard({ icon: Icon, title, kind, delay, children }: SignalCardProps) {
  return (
    <li
      style={{ animationDelay: `${delay}ms`, animationFillMode: "backwards" }}
      className="flex flex-col gap-3 rounded-2xl border p-4 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-3 motion-safe:duration-500"
    >
      <div className="flex items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Icon className="size-[18px]" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{title}</span>
        <span className="shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
          {kind}
        </span>
      </div>
      <div aria-hidden="true" className="flex flex-col gap-3">
        {children}
      </div>
    </li>
  )
}

export function BudgetPreview() {
  return (
    <>
      <div className="flex items-baseline justify-between">
        <span className="text-2xl font-semibold tabular-nums">
          $142 <span className="text-sm font-normal text-muted-foreground">of $200</span>
        </span>
        <span className="text-sm font-medium text-primary tabular-nums">$58 left</span>
      </div>
      <div className="relative pb-5">
        <div className="h-2 overflow-hidden rounded-full bg-muted">
          <div className="h-full w-[71%] rounded-full bg-primary motion-safe:animate-in motion-safe:slide-in-from-left motion-safe:duration-1000" />
        </div>
        {BUDGET_NOTCHES.map(({ label, position }) => (
          <span
            key={label}
            style={{ left: position }}
            className={`absolute top-0 flex flex-col items-start ${position === "0%" ? "" : "-translate-x-1/2 items-center"}`}
          >
            <span className="h-2 w-px bg-foreground/30" />
            <span className="mt-1 whitespace-nowrap text-[10px] text-muted-foreground">{label}</span>
          </span>
        ))}
      </div>
    </>
  )
}

export function ReturnPreview({ showPurchase = true }: { showPurchase?: boolean }) {
  return (
    <>
      {showPurchase && (
        <div className="flex items-center gap-3 rounded-xl bg-muted/60 p-2.5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-background">
            <Footprints className="size-4 text-muted-foreground" />
          </span>
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-medium">Running shoes</span>
            <span className="text-xs text-muted-foreground">Bought Oct 11 · $129.00</span>
          </div>
        </div>
      )}
      <div className="flex items-baseline justify-between">
        <span className="text-2xl font-semibold tabular-nums">
          3 days <span className="text-sm font-normal text-muted-foreground">left</span>
        </span>
        <span className="text-sm text-muted-foreground">Closes Oct 25</span>
      </div>
      <div className="flex gap-1">
        {Array.from({ length: 14 }, (_, index) => (
          <span
            key={index}
            className={index < 11 ? "h-2 flex-1 rounded-full bg-muted-foreground/25" : "h-2 flex-1 rounded-full bg-primary"}
          />
        ))}
      </div>
    </>
  )
}

export function TrackingPreview() {
  return (
    <>
      <div className="flex items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <span className="text-2xl font-semibold tabular-nums">
            $286 <span className="text-sm font-normal text-muted-foreground">this month</span>
          </span>
          <span className="inline-flex w-fit items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
            <ArrowUpRight className="size-3" />
            12% vs last month
          </span>
        </div>
        <div className="flex h-14 items-end gap-2">
          {WEEKLY_GROCERIES.map(({ week, height }, index) => (
            <div key={week} className="flex h-full flex-col items-center justify-end gap-1">
              <span
                style={{ height: `${height}%` }}
                className={index === WEEKLY_GROCERIES.length - 1 ? "w-3.5 rounded-sm bg-primary" : "w-3.5 rounded-sm bg-primary/25"}
              />
              <span className="text-[10px] leading-none text-muted-foreground">{week}</span>
            </div>
          ))}
        </div>
      </div>
    </>
  )
}

export function SignalsStep() {
  return (
    <div className="flex w-full flex-col gap-6">
      <StepHeading
        title="Monitor spending with Signals"
        description="Set it once and Tab Up keeps watch."
      />
      <ul
        className="flex flex-col gap-4"
        aria-label="Example signals: a dining out budget with 142 of 200 dollars spent and an alert at 80 percent, a running shoes return window with 3 days left, and groceries tracked at 286 dollars this month"
      >
        <SignalCard icon={Wallet} title="Dining out" kind="Budget" delay={0}>
          <BudgetPreview />
        </SignalCard>
        <SignalCard icon={Undo2} title="Return window" kind="Reminder" delay={100}>
          <ReturnPreview />
        </SignalCard>
        <SignalCard icon={Eye} title="Groceries" kind="Tracking" delay={200}>
          <TrackingPreview />
        </SignalCard>
      </ul>
    </div>
  )
}
