import { Coffee, History, MessageSquareText, Plus, Smartphone, Sparkles, TrendingUp } from "lucide-react"
import { StepHeading } from "@/components/onboarding/step-heading"

const CAPABILITIES = [
  { icon: History, label: "Look up past purchases", example: "When did I buy my laptop?" },
  { icon: Plus, label: "Add new expenses", example: "Add $14 lunch at Sweetgreen" },
  { icon: TrendingUp, label: "Analyze your spending", example: "Where did most of my money go?" },
]

const EXAMPLE_RECEIPTS = [
  { date: "Oct 19", vendor: "Blue Bottle Coffee", total: "$8.50" },
  { date: "Oct 20", vendor: "Philz Coffee", total: "$6.90" },
  { date: "Oct 22", vendor: "Sightglass", total: "$8.00" },
]

const FOLLOW_UPS = ["Compare to last week", "Set a budget"]

const BUBBLE_BASE =
  "rounded-2xl px-3.5 py-2 text-sm motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-500"

function delay(ms: number) {
  return { animationDelay: `${ms}ms`, animationFillMode: "backwards" } as const
}

interface ChannelCardProps {
  icon: typeof Smartphone
  label: string
  delayMs: number
}

function ChannelCard({ icon: Icon, label, delayMs }: ChannelCardProps) {
  return (
    <li
      style={delay(delayMs)}
      className="flex items-center gap-2.5 rounded-2xl border p-3.5 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-3 motion-safe:duration-500"
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <span className="text-sm font-medium">{label}</span>
    </li>
  )
}

export function AssistantStep() {
  return (
    <div className="flex w-full flex-col gap-6">
      <StepHeading
        title="Meet your Assistant"
        description="Ask anything. It knows your receipts, budgets, and signals."
      />

      <ul className="grid grid-cols-2 gap-4" aria-label="Where to reach the assistant: by text or in the app">
        <ChannelCard icon={MessageSquareText} label="By text" delayMs={0} />
        <ChannelCard icon={Smartphone} label="In the app" delayMs={80} />
      </ul>

      <div
        className="flex flex-col gap-3 rounded-2xl border p-4"
        role="img"
        aria-label="Example conversation. You ask what you spent at coffee shops this week. The assistant answers 23 dollars 40 cents across 3 receipts and lists them: Blue Bottle Coffee 8 dollars 50 cents, Philz Coffee 6 dollars 90 cents, Sightglass 8 dollars. It suggests comparing to last week or setting a budget."
      >
        <div style={delay(0)} className={`${BUBBLE_BASE} max-w-[85%] self-end bg-primary text-primary-foreground`}>
          What did I spend at coffee shops this week?
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-end gap-2">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
              <Sparkles className="size-3.5" aria-hidden="true" />
            </span>
            <div style={delay(350)} className={`${BUBBLE_BASE} max-w-[85%] bg-muted`}>
              You spent $23.40 across 3 receipts.
            </div>
          </div>

          <div
            style={delay(700)}
            className="ml-9 overflow-hidden rounded-xl border bg-card motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-500"
          >
            <ul className="divide-y">
              {EXAMPLE_RECEIPTS.map(({ date, vendor, total }) => (
                <li key={vendor} className="flex items-center gap-3 px-3 py-2">
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Coffee className="size-3.5" aria-hidden="true" />
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm">{vendor}</span>
                    <span className="text-xs tabular-nums text-muted-foreground">{date}</span>
                  </div>
                  <span className="shrink-0 text-sm font-medium tabular-nums">{total}</span>
                </li>
              ))}
            </ul>
            <div className="flex items-baseline justify-between border-t bg-muted/50 px-3 py-2">
              <span className="text-xs font-medium text-muted-foreground">Total</span>
              <span className="text-sm font-semibold tabular-nums">$23.40</span>
            </div>
          </div>

          <ul style={delay(1000)} className="ml-9 flex flex-wrap gap-1.5 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-500">
            {FOLLOW_UPS.map((label) => (
              <li key={label} className="rounded-full border px-3 py-1 text-xs font-medium text-muted-foreground">
                {label}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <ul className="flex flex-col gap-4" aria-label="What the assistant can do">
        {CAPABILITIES.map(({ icon: Icon, label, example }, index) => (
          <li
            key={label}
            style={delay(1200 + index * 80)}
            className="flex items-center gap-3 rounded-2xl border p-3.5 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-500"
          >
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Icon className="size-[18px]" aria-hidden="true" />
            </span>
            <div className="flex min-w-0 flex-col">
              <span className="text-sm font-medium">{label}</span>
              <span className="truncate text-xs text-muted-foreground">&ldquo;{example}&rdquo;</span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
