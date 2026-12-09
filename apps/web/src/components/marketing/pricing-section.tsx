import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, CreditCard } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DiscountChip, PlanPrice } from "@/components/billing/plan-price"
import { Reveal } from "@/components/marketing/reveal"
import { SectionHeading } from "@/components/marketing/section-heading"
import { Spinner } from "@/components/ui/spinner"
import { preferredPlanId, type Plan } from "@/lib/billing/plans"
import { usePlans } from "@/lib/billing/use-billing"
import { cn } from "@/lib/utils"

function planGridClass(count: number): string {
  if (count <= 1) return "mx-auto grid w-full max-w-sm gap-5"
  if (count === 2) return "grid gap-5 sm:grid-cols-2"
  if (count === 3) return "grid gap-5 sm:grid-cols-2 lg:grid-cols-3"
  return "grid gap-5 sm:grid-cols-2 lg:grid-cols-4"
}

function PlanTile({
  plan,
  selected,
  onSelect,
}: {
  plan: Plan
  selected: boolean
  onSelect: () => void
}) {
  const isFree = plan.priceCents === 0
  const features = Array.isArray(plan.features) ? plan.features : []

  return (
    <article
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        "flex h-full cursor-pointer flex-col gap-5 rounded-2xl border bg-card p-6",
        selected && "border-foreground shadow-sm ring-1 ring-foreground",
      )}
    >
      <header className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-semibold">{plan.name}</h3>
          <div className="flex items-center gap-2">
            <DiscountChip plan={plan} />
            {plan.popular && (
              <span className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-medium text-primary-foreground">
                Popular
              </span>
            )}
          </div>
        </div>
        <PlanPrice
          plan={plan}
          period={isFree ? "forever" : "/ month"}
          amountClassName="text-4xl tracking-tight"
        />
      </header>

      <Button asChild variant={selected ? "default" : "outline"} className="h-11 w-full rounded-full">
        <Link to={`/auth/sign-up?plan=${encodeURIComponent(plan.id)}`} onClick={(event) => event.stopPropagation()}>
          {isFree ? "Start for free" : `Get ${plan.name}`}
        </Link>
      </Button>

      {features.length > 0 && (
        <ul className="grid gap-2.5 border-t pt-5">
          {features.map((feature) => (
            <li key={feature} className="flex items-start gap-2 text-sm">
              <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
              <span className="text-pretty">{feature}</span>
            </li>
          ))}
        </ul>
      )}
    </article>
  )
}

export function PricingSection() {
  const { plans, isLoading, error } = usePlans()
  const visible = plans.filter((plan) => plan.hidden !== true)
  const [chosenId, setChosenId] = useState<string | null>(null)
  const selectedId =
    chosenId && visible.some((plan) => plan.id === chosenId) ? chosenId : preferredPlanId(visible)

  return (
    <section id="pricing" aria-labelledby="pricing-title" className="relative isolate scroll-mt-24 overflow-hidden">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-12 px-5 py-16 sm:px-8 sm:py-20">
        <Reveal>
          <div id="pricing-title" className="contents">
            <SectionHeading
              icon={CreditCard}
              title="Pick your plan"
              description="Start free, then upgrade anytime for more scans, Signals, and Assistant usage. Change plans whenever you need."
            />
          </div>
        </Reveal>

        {isLoading ? (
          <div className="flex justify-center py-12" role="status" aria-label="Loading plans">
            <Spinner className="size-6" />
          </div>
        ) : visible.length === 0 ? (
          <p className="text-center text-sm text-muted-foreground" role="status">
            {error ? "Plans are unavailable right now. Please try again in a moment." : "No plans are available right now."}
          </p>
        ) : (
          <ul role="radiogroup" aria-label="Plans" className={planGridClass(visible.length)}>
            {visible.map((plan, index) => (
              <li key={plan.id}>
                <Reveal className="h-full" delay={index * 80}>
                  <PlanTile
                    plan={plan}
                    selected={plan.id === selectedId}
                    onSelect={() => setChosenId(plan.id)}
                  />
                </Reveal>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
