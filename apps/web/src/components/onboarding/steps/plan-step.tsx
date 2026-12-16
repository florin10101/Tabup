import { Check, CreditCard } from 'lucide-react'
import { StepHeading } from '@/components/onboarding/step-heading'
import { CheckoutDialog } from '@/components/billing/checkout-dialog'
import { DiscountChip, PlanPrice } from '@/components/billing/plan-price'
import { Spinner } from '@/components/ui/spinner'
import { finalizeCheckoutRequest, usePlans, type PublicPlan } from '@/lib/billing/use-billing'
import type { PlanId } from '@/lib/billing/plans'
import { cn } from '@/lib/utils'

interface PlanStepProps {
  selectedPlanId: PlanId
  onSelectedPlanChange: (planId: PlanId) => void
  checkoutOpen: boolean
  onCheckoutOpenChange: (open: boolean) => void
  onPlanActivated: () => void
}

export function PlanStep({
  selectedPlanId,
  onSelectedPlanChange,
  checkoutOpen,
  onCheckoutOpenChange,
  onPlanActivated,
}: PlanStepProps) {
  const { plans, isLoading: plansLoading } = usePlans()
  const selectedPlan = plans.find((plan) => plan.id === selectedPlanId)
  const checkoutPlan = checkoutOpen ? (selectedPlan ?? null) : null

  const handleComplete = async () => {
    await finalizeCheckoutRequest().catch(() => undefined)
    onCheckoutOpenChange(false)
    onPlanActivated()
  }

  return (
    <div className="flex flex-col gap-6">
      <StepHeading
        icon={CreditCard}
        title="Pick your plan"
        description={
          selectedPlan
            ? `${selectedPlan.name} is selected to get you started. You can switch plans any time in Settings.`
            : 'Choose a plan to get started. You can change it any time in Settings.'
        }
      />

      {plansLoading ? (
        <div className="flex justify-center py-8" role="status" aria-label="Loading plans">
          <Spinner className="size-5" />
        </div>
      ) : (
        <div role="radiogroup" aria-label="Plan" className="grid gap-3">
          {plans.map((plan) => (
            <SelectablePlan
              key={plan.id}
              plan={plan}
              selected={plan.id === selectedPlanId}
              onSelect={() => onSelectedPlanChange(plan.id)}
            />
          ))}
        </div>
      )}

      <CheckoutDialog
        plan={checkoutPlan}
        onOpenChange={onCheckoutOpenChange}
        onComplete={handleComplete}
      />
    </div>
  )
}

function SelectablePlan({
  plan,
  selected,
  onSelect,
}: {
  plan: PublicPlan
  selected: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        'grid gap-3 rounded-lg border bg-card p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        selected ? 'border-foreground ring-1 ring-foreground' : 'hover:border-foreground/30',
      )}
    >
      <span className="grid gap-2">
        <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span
              aria-hidden
              className={cn(
                'flex size-5 shrink-0 items-center justify-center rounded-full border',
                selected ? 'border-foreground bg-foreground text-background' : 'border-muted-foreground/40',
              )}
            >
              {selected && <Check className="size-3" />}
            </span>
            <span className="text-base font-semibold text-foreground">{plan.name}</span>
            {plan.popular && (
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">Popular</span>
            )}
          </span>
          <PlanPrice plan={plan} />
        </span>
        <DiscountChip plan={plan} />
      </span>

      <ul className="grid gap-2">
        {plan.features.map((feature) => (
          <li key={feature} className="flex items-start gap-2 text-sm text-foreground">
            <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
            <span className="text-pretty">{feature}</span>
          </li>
        ))}
      </ul>
    </button>
  )
}
