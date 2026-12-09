import { Tag } from 'lucide-react'
import type { PlanCoupon } from '@/lib/billing/plans'

function formatExpiry(iso: string | null) {
  if (!iso) return 'Does not expire'
  return new Date(iso).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })
}

function formatPercent(percentOff: number | null) {
  if (percentOff == null || !Number.isFinite(percentOff)) return '—'
  const rounded = Math.round(percentOff * 100) / 100
  return `${rounded}% off`
}

/** Compact "100% off" label from a Stripe coupon. */
export function couponOffLabel(coupon: PlanCoupon): string | null {
  if (coupon.percentOff == null || !Number.isFinite(coupon.percentOff)) return null
  const rounded = Math.round(coupon.percentOff * 100) / 100
  return `${rounded}% off`
}

/** POC-style term: "for 1 yr", "for 6 mo", or "until 12/1/27". */
export function couponTermLabel(coupon: PlanCoupon): string | null {
  if (!coupon.expiresAt) return null
  const end = new Date(coupon.expiresAt)
  if (Number.isNaN(end.getTime())) return null
  const now = new Date()
  if (end.getTime() <= now.getTime()) return null

  let months = (end.getFullYear() - now.getFullYear()) * 12 + (end.getMonth() - now.getMonth())
  if (end.getDate() < now.getDate()) months -= 1

  if (months >= 12 && months % 12 === 0) {
    const years = months / 12
    return `for ${years} yr${years === 1 ? '' : 's'}`
  }
  if (months >= 1) return `for ${months} mo`
  return `until ${end.toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', year: '2-digit' })}`
}

export function couponChipLabel(coupon: PlanCoupon): string | null {
  const off = couponOffLabel(coupon)
  if (!off) return null
  const term = couponTermLabel(coupon)
  return term ? `${off} ${term}` : off
}

export function couponDisplayName(coupon: PlanCoupon): string | null {
  const raw = (coupon.name || coupon.code || '').trim()
  if (!raw) return null
  return raw.charAt(0).toUpperCase() + raw.slice(1)
}

/** Lists the coupon behind a discounted plan price. */
export function PlanCouponDetails({
  coupon,
  variant = 'details',
}: {
  coupon: PlanCoupon
  variant?: 'details' | 'badge' | 'bar'
}) {
  if (variant === 'badge') {
    const label = couponChipLabel(coupon)
    if (!label) return null
    return (
      <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-success/10 px-3 py-1.5 text-sm font-medium text-success">
        <Tag aria-hidden className="size-3.5 shrink-0" />
        {label}
      </span>
    )
  }

  if (variant === 'bar') {
    const off = couponOffLabel(coupon)
    if (!off) return null
    const end = coupon.expiresAt ? formatExpiry(coupon.expiresAt) : null
    const until = end && end !== 'Does not expire' ? end : null
    return (
      <div className="flex items-center justify-between gap-4 rounded-md bg-muted px-3 py-2 text-sm">
        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
          <Tag className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          {off}
        </span>
        {until ? <span className="text-muted-foreground">{`Until ${until}`}</span> : null}
      </div>
    )
  }

  return (
    <dl className="grid gap-1.5 rounded-md bg-muted p-3 text-sm">
      <div className="flex items-baseline justify-between gap-3">
        <dt className="text-muted-foreground">Active coupon</dt>
        <dd className="font-medium text-foreground">{coupon.code || 'Applied'}</dd>
      </div>
      <div className="flex items-baseline justify-between gap-3">
        <dt className="text-muted-foreground">Name</dt>
        <dd className="text-right text-foreground">{coupon.name || '—'}</dd>
      </div>
      <div className="flex items-baseline justify-between gap-3">
        <dt className="text-muted-foreground">Discount</dt>
        <dd className="text-foreground">{formatPercent(coupon.percentOff)}</dd>
      </div>
      <div className="flex items-baseline justify-between gap-3">
        <dt className="text-muted-foreground">Expires</dt>
        <dd className="text-foreground">{formatExpiry(coupon.expiresAt)}</dd>
      </div>
    </dl>
  )
}
