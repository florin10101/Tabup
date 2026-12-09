import type { ReactNode } from 'react'
import { Tag } from 'lucide-react'
import { couponChipLabel } from '@/components/billing/plan-coupon-details'
import { effectivePriceCents, formatPrice, hasPlanDiscount, type Plan } from '@/lib/billing/plans'
import { cn } from '@/lib/utils'

export function DiscountChip({ plan, className }: { plan: Pick<Plan, 'coupon'>; className?: string }) {
  const label = plan.coupon ? couponChipLabel(plan.coupon) : null
  if (!label) return null
  return (
    <span
      className={cn(
        'inline-flex w-fit items-center gap-1.5 rounded-full bg-success/10 px-3 py-1.5 text-sm font-medium text-success',
        className,
      )}
    >
      <Tag aria-hidden className="size-3.5 shrink-0" />
      {label}
    </span>
  )
}

interface PlanPriceProps {
  plan: Pick<Plan, 'priceCents' | 'discountedPriceCents'>
  period?: ReactNode
  className?: string
  amountClassName?: string
  compareClassName?: string
  periodClassName?: string
}

export function PlanPrice({
  plan,
  period,
  className,
  amountClassName,
  compareClassName,
  periodClassName,
}: PlanPriceProps) {
  const discounted = hasPlanDiscount(plan)
  const finalCents = effectivePriceCents(plan)
  const defaultSuffix = plan.priceCents > 0 ? '/ month' : null
  const suffix = period === undefined ? defaultSuffix : period

  return (
    <span className={cn('flex flex-wrap items-baseline gap-x-1.5 text-sm text-muted-foreground', className)}>
      {discounted && (
        <>
          <span className="sr-only">Original price</span>
          <s className={cn('tabular-nums', compareClassName)}>{formatPrice(plan.priceCents)}</s>
          <span className="sr-only">Discounted price</span>
        </>
      )}
      <span className={cn('text-lg font-semibold tabular-nums text-foreground', amountClassName)}>
        {formatPrice(finalCents)}
      </span>
      {suffix ? <span className={periodClassName}>{suffix}</span> : null}
    </span>
  )
}
