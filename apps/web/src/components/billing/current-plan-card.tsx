import type { ReactNode } from 'react'
import { AlertTriangle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { PlanCouponDetails } from '@/components/billing/plan-coupon-details'
import { UsageMeters } from '@/components/billing/usage-meters'
import { effectivePriceCents, formatPrice, type BillingSummary } from '@/lib/billing/plans'
import type { PublicPlan } from '@/lib/billing/use-billing'
import { cn } from '@/lib/utils'

function formatDate(iso: string | null, style: 'long' | 'short' = 'long') {
  if (!iso) return null
  return new Date(iso).toLocaleDateString(undefined, {
    month: style === 'long' ? 'long' : 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

type StatusTone = 'success' | 'muted' | 'destructive'

const TONE_CLASSES: Record<StatusTone, string> = {
  success: 'bg-success/10 text-success',
  muted: 'bg-muted text-muted-foreground',
  destructive: 'bg-destructive/10 text-destructive',
}

function StatusPill({ tone, children }: { tone: StatusTone; children: ReactNode }) {
  return (
    <span className={cn('inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-xs font-medium', TONE_CLASSES[tone])}>
      {children}
    </span>
  )
}

interface CurrentPlanCardProps {
  summary: BillingSummary
  plans: PublicPlan[]
  onCancel: () => void
  onUndoPending: () => void
  isUndoing: boolean
}

export function CurrentPlanCard({
  summary,
  plans,
  onCancel,
  onUndoPending,
  isUndoing,
}: CurrentPlanCardProps) {
  const isFree = summary.planId === 'free'
  const renewal = formatDate(summary.renewsAt)
  const pending = summary.pending
  const pendingDate = pending ? formatDate(pending.effectiveAt) : null
  const pendingPlan = pending ? plans.find((plan) => plan.id === pending.planId) : null
  const canCancel = !isFree && !pending && plans.some((plan) => plan.id === 'free')
  const nextChargeCents = effectivePriceCents(summary.plan)
  const status: { tone: StatusTone; label: string } | null =
    summary.status === 'past_due'
      ? { tone: 'destructive', label: 'Payment failed' }
      : pending && pendingDate
        ? {
            tone: 'muted',
            label:
              pending.planId === 'free'
                ? `Cancels ${formatDate(pending.effectiveAt, 'short')}`
                : `Changes ${formatDate(pending.effectiveAt, 'short')}`,
          }
        : isFree
          ? null
          : { tone: 'success', label: 'Active' }

  return (
    <section aria-label="Current plan" className="grid gap-4 rounded-2xl border bg-card p-4">
      <div className="grid gap-3">
        <div className="flex items-start justify-between gap-4">
          <div className="grid gap-1">
            <p className="text-xs text-muted-foreground">Current plan</p>
            <h2 className="text-xl font-semibold leading-none text-foreground">{summary.plan.name}</h2>
          </div>
          {status && <StatusPill tone={status.tone}>{status.label}</StatusPill>}
        </div>

        {summary.plan.coupon ? <PlanCouponDetails coupon={summary.plan.coupon} variant="bar" /> : null}

        {!isFree && renewal && !pending && (
          <p className="text-sm text-muted-foreground">
            Next charge <span className="font-medium text-foreground">{formatPrice(nextChargeCents)}</span>
            {` on ${renewal}`}
          </p>
        )}
      </div>

      {pending && pendingDate && (
        <div className="grid gap-3 rounded-md bg-muted p-3 text-sm">
          <p className="text-pretty text-foreground">
            {pending.planId === 'free'
              ? `Your subscription ends on ${pendingDate}, then you move to Free.`
              : `You move to ${pendingPlan?.name ?? pending.planId} on ${pendingDate}.`}
          </p>
          <Button type="button" variant="outline" size="sm" className="w-fit" disabled={isUndoing} onClick={onUndoPending}>
            {isUndoing ? <Spinner className="size-4" /> : 'Keep my current plan'}
          </Button>
        </div>
      )}

      {summary.status === 'past_due' && (
        <div className="flex items-start gap-2 rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <p className="text-pretty">Your last payment didn&apos;t go through. Update your card to keep {summary.plan.name}.</p>
        </div>
      )}

      {summary.overLimitKinds.length > 0 && (
        <p className="text-pretty rounded-md bg-muted p-3 text-sm text-muted-foreground">
          You&apos;re over the limit on this plan for some items. Everything you already have is kept, but you can&apos;t
          add more until you&apos;re back under it.
        </p>
      )}

      {canCancel && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="w-fit text-destructive hover:bg-destructive/10 hover:text-destructive"
          onClick={onCancel}
        >
          Cancel subscription
        </Button>
      )}

      <div className="grid gap-3 border-t pt-5">
        <h3 className="text-sm font-medium text-foreground">Usage This Period</h3>
        <UsageMeters usage={summary.usage} planId={summary.planId} />
      </div>
    </section>
  )
}
