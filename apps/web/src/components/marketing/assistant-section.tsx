import type { ReactNode } from "react"
import { Check, History, MessageSquareText, Plus, Receipt, ShieldCheck, Smartphone, Sparkles, TrendingUp } from "lucide-react"
import { FeatureCard } from "@/components/marketing/feature-card"
import { Reveal } from "@/components/marketing/reveal"
import { SectionHeading } from "@/components/marketing/section-heading"

const CHANNELS = [
  { icon: MessageSquareText, label: "By text" },
  { icon: Smartphone, label: "In the app" },
]

function PreviewFrame({ prompt, label, children }: { prompt: string; label: string; children: ReactNode }) {
  return (
    <div className="flex h-[248px] flex-col gap-2.5">
      <div className="max-w-[85%] self-end rounded-2xl bg-primary px-3.5 py-2 text-sm text-primary-foreground">
        {prompt}
      </div>
      <div className="flex flex-1 flex-col gap-2.5 rounded-2xl bg-muted p-3.5">
        <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-background text-foreground">
            {label === "Expense added" ? (
              <Check className="size-3" aria-hidden="true" />
            ) : (
              <Sparkles className="size-3" aria-hidden="true" />
            )}
          </span>
          {label}
        </div>
        <div className="flex flex-1 flex-col justify-between gap-2.5">{children}</div>
      </div>
    </div>
  )
}

function LookupPreview() {
  return (
    <PreviewFrame prompt="When did I buy my fridge?" label="Found 1 receipt">
      <p className="text-sm">
        You bought it on <span className="font-medium">March 4</span>{" "}
        at Lowe&apos;s.
      </p>
      <div className="overflow-hidden rounded-lg border bg-background">
        <div className="flex items-center gap-2.5 px-2.5 py-2">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Receipt className="size-4" aria-hidden="true" />
          </span>
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-medium">Lowe&apos;s</span>
            <span className="text-xs text-muted-foreground">Mar 4</span>
          </div>
          <span className="text-sm font-semibold tabular-nums">$998.00</span>
        </div>
        <div className="flex flex-col gap-1.5 border-t bg-muted/40 px-2.5 py-2">
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 font-medium">
              <ShieldCheck className="size-3.5 text-primary" aria-hidden="true" />
              Warranty active
            </span>
            <span className="text-muted-foreground">Ends Mar 4, next year</span>
          </div>
          <div
            className="h-1 overflow-hidden rounded-full bg-muted"
            role="img"
            aria-label="About two thirds of the one year warranty has passed"
          >
            <div className="h-full w-[70%] rounded-full bg-primary" />
          </div>
        </div>
      </div>
    </PreviewFrame>
  )
}

const ADDED_EXPENSE = [
  { label: "Merchant", value: "Sweetgreen" },
  { label: "Date", value: "Nov 12" },
  { label: "Category", value: "Dining" },
  { label: "Amount", value: "$14.00", accent: true },
]

function AddPreview() {
  return (
    <PreviewFrame prompt="Add $14 for lunch at Sweetgreen" label="Expense added">
      <dl className="flex flex-1 flex-col justify-between gap-2 rounded-lg border bg-background px-3 py-2.5 text-sm">
        {ADDED_EXPENSE.map(({ label, value }) => (
          <div key={label} className="flex items-center justify-between gap-3">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </PreviewFrame>
  )
}

const SPENDING_ROWS = [
  { category: "Plumbing", amount: "$2,412", share: 100 },
  { category: "HVAC", amount: "$1,168", share: 48 },
  { category: "Appliances", amount: "$998", share: 41 },
]

function AnalyzePreview() {
  return (
    <PreviewFrame prompt="Repairs spent this year?" label="Repairs this year">
      <div className="flex flex-1 flex-col justify-between gap-2 rounded-lg border bg-background px-3 py-2.5">
        {SPENDING_ROWS.map(({ category, amount, share }) => (
          <div key={category} className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-sm">
              <span>{category}</span>
              <span className="font-medium tabular-nums">{amount}</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-foreground/80" style={{ width: `${share}%` }} />
            </div>
          </div>
        ))}
      </div>
    </PreviewFrame>
  )
}

export function AssistantSection() {
  return (
    <section id="assistant" aria-labelledby="assistant-title" className="relative isolate scroll-mt-24 overflow-hidden">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-12 px-5 py-16 sm:px-8 sm:py-20">
        <Reveal>
          <div className="flex flex-col items-center gap-6">
            <div id="assistant-title" className="contents">
              <SectionHeading
                icon={Sparkles}
                title="Meet your Assistant"
                description="Ask anything, by text or in the app. It knows your receipts, budgets, and Signals."
              />
            </div>
            <ul
              className="flex flex-wrap items-center justify-center gap-2"
              aria-label="Where to reach the assistant: by text or in the app"
            >
              {CHANNELS.map(({ icon: Icon, label }) => (
                <li
                  key={label}
                  className="flex items-center gap-1.5 rounded-full border bg-card py-1 pr-3 pl-1.5 text-xs font-medium"
                >
                  <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <Icon className="size-3" aria-hidden="true" />
                  </span>
                  {label}
                </li>
              ))}
            </ul>
          </div>
        </Reveal>

        <ul className="grid gap-5 lg:grid-cols-3">
          <li>
            <Reveal className="h-full" delay={0}>
              <FeatureCard
                icon={History}
                title="Look up past purchases"
                description="Find any receipt in seconds, without digging through old emails."
              >
                <LookupPreview />
              </FeatureCard>
            </Reveal>
          </li>
          <li>
            <Reveal className="h-full" delay={100}>
              <FeatureCard
                icon={Plus}
                title="Add new expenses"
                description="Say what you spent and the Assistant files it for you."
              >
                <AddPreview />
              </FeatureCard>
            </Reveal>
          </li>
          <li>
            <Reveal className="h-full" delay={200}>
              <FeatureCard
                icon={TrendingUp}
                title="Analyze your spending"
                description="Ask where your money went and get a straight answer."
              >
                <AnalyzePreview />
              </FeatureCard>
            </Reveal>
          </li>
        </ul>
      </div>
    </section>
  )
}
