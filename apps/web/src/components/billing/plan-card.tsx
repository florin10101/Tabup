import { Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DiscountChip, PlanPrice } from '@/components/billing/plan-price'
import { Spinner } from '@/components/ui/spinner'
import type { PublicPlan } from '@/lib/billing/use-billing'
import { cn } from '@/lib/utils'

export type PlanCardAction = 'current' | 'upgrade' | 'downgrade' | 'select'

interface PlanCardProps {
  plan: PublicPlan
  action: PlanCardAction
  busy?: boolean
  disabled?: boolean
  label?: string
  onSelect?: () => void
}

const ACTION_LABEL: Record<PlanCardAction, (name: string) => string> = {
  current: () => 'Current plan',
  upgrade: (name) => `Upgrade to ${name}`,
  downgrade: (name) => `Switch to ${name}`,
  select: (name) => `Choose ${name}`,
}

export function PlanCard({ plan, action, busy, disabled, label, onSelect }: PlanCardProps) {
  const isCurrent = action === 'current'
  const isPositive = action === 'upgrade' || action === 'select'
  return (
    <section
      aria-label={`${plan.name} plan`}
      className={cn('grid gap-4 rounded-2xl border bg-card p-4', isCurrent && 'border-foreground/30')}
    >
      <header className="grid gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-foreground">{plan.name}</h3>
            {plan.popular && !isCurrent && (
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">Popular</span>
            )}
          </div>
          <PlanPrice plan={plan} />
        </div>
        <DiscountChip plan={plan} />
      </header>

      <ul className="grid gap-2">
        {plan.features.map((feature) => (
          <li key={feature} className="flex items-start gap-2 text-sm text-foreground">
            <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
            <span className="text-pretty">{feature}</span>
          </li>
        ))}
      </ul>

      <Button
        type="button"
        variant={isCurrent || action === 'downgrade' ? 'outline' : 'default'}
        className={cn(
          'w-full',
          isPositive &&
            'bg-success-solid text-success-foreground hover:bg-success-solid-hover disabled:opacity-70',
        )}
        disabled={isCurrent || disabled || busy}
        onClick={onSelect}
      >
        {busy ? <Spinner className="size-4" /> : (label ?? ACTION_LABEL[action](plan.name))}
      </Button>
    </section>
  )
}
