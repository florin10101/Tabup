import type { ReactNode } from "react"
import { Eye, Radar, Undo2, Wallet } from "lucide-react"
import { FeatureCard } from "@/components/marketing/feature-card"
import { Reveal } from "@/components/marketing/reveal"
import { SectionHeading } from "@/components/marketing/section-heading"
import { BudgetPreview, ReturnPreview, TrackingPreview } from "@/components/onboarding/steps/signals-step"

function PreviewFrame({ children }: { children: ReactNode }) {
  return (
    <div className="-mt-1 flex h-[96px] flex-col justify-center gap-3 rounded-xl border bg-muted/40 px-4 py-3">{children}</div>
  )
}

export function SignalsSection() {
  return (
    <section id="signals" aria-labelledby="signals-title" className="relative isolate scroll-mt-24 overflow-hidden">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-12 px-5 py-16 sm:px-8 sm:py-20">
        <Reveal>
          <div id="signals-title" className="contents">
            <SectionHeading
              icon={Radar}
              title="Monitor spending with Signals"
              description="Setup a Signal and Tab Up keeps watch, so budgets, return windows, and expense trends are easier to manage."
            />
          </div>
        </Reveal>

        <ul className="grid gap-5 lg:grid-cols-3">
          <li>
            <Reveal className="h-full" delay={0}>
              <FeatureCard
                className="md:min-h-0"
                icon={Wallet}
                title="Dining out"
                tag="Budget"
                description="Set a limit and get a heads-up at 80%, before you overspend."
              >
                <PreviewFrame>
                  <BudgetPreview />
                </PreviewFrame>
              </FeatureCard>
            </Reveal>
          </li>
          <li>
            <Reveal className="h-full" delay={100}>
              <FeatureCard
                className="md:min-h-0"
                icon={Undo2}
                title="Return window"
                tag="Reminder"
                description="Tab Up counts down the days so you return it while you still can."
              >
                <PreviewFrame>
                  <ReturnPreview showPurchase={false} />
                </PreviewFrame>
              </FeatureCard>
            </Reveal>
          </li>
          <li>
            <Reveal className="h-full" delay={200}>
              <FeatureCard
                className="md:min-h-0"
                icon={Eye}
                title="Groceries"
                tag="Tracking"
                description="Follow a category and see how it trends against last month."
              >
                <PreviewFrame>
                  <TrackingPreview />
                </PreviewFrame>
              </FeatureCard>
            </Reveal>
          </li>
        </ul>
      </div>
    </section>
  )
}
