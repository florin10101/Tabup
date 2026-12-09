import { useState } from 'react'
import useSWR from 'swr'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog'
import { couponChipLabel, couponDisplayName, couponTermLabel } from '@/components/billing/plan-coupon-details'
import { comparePlans, effectivePriceCents, formatPrice, hasPlanDiscount, type BillingSummary } from '@/lib/billing/plans'
import { changePlanRequest, previewPlanChangeRequest, type PublicPlan } from '@/lib/billing/use-billing'

interface ChangePlanDialogProps {
  target: PublicPlan | null
  summary: BillingSummary
  onOpenChange: (open: boolean) => void
}

function formatDate(iso: string | null) {
  if (!iso) return 'the end of your billing period'
  return new Date(iso).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })
}

export function ChangePlanDialog({ target, summary, onOpenChange }: ChangePlanDialogProps) {
  const [isSaving, setIsSaving] = useState(false)
  const isUpgrade = !!target && comparePlans(target.id, summary.planId) > 0
  const toFree = target?.id === 'free'
  const targetCoupon = target?.coupon
  const currentCoupon = summary.plan.coupon
  const targetTerm = targetCoupon ? couponTermLabel(targetCoupon) : null
  const currentDiscountLabel = currentCoupon ? couponChipLabel(currentCoupon) : null
  const currentDiscountName = currentCoupon ? couponDisplayName(currentCoupon) : null

  const { data: amountDueCents, isLoading: isPreviewing } = useSWR(
    target && isUpgrade ? ['plan-change-preview', target.id] : null,
    () => previewPlanChangeRequest(target!.id),
    { revalidateOnFocus: false, shouldRetryOnError: false },
  )

  async function confirm() {
    if (!target) return
    setIsSaving(true)
    try {
      await changePlanRequest(target.id)
      toast.success(
        isUpgrade ? `You're now on ${target.name}.` : `Your plan will change on ${formatDate(summary.renewsAt)}.`,
      )
      onOpenChange(false)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'We couldn’t change your plan.')
    } finally {
      setIsSaving(false)
    }
  }

  const title = !target
    ? 'Change Plan'
    : toFree
      ? 'Cancel Subscription'
      : isUpgrade
        ? `Upgrade to ${target.name}`
        : `Switch to ${target.name}`

  return (
    <ResponsiveDialog open={!!target} onOpenChange={(open) => !isSaving && onOpenChange(open)}>
      <ResponsiveDialogContent>
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>{title}</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            {!target
              ? ''
              : isUpgrade
                ? 'Your new limits apply right away.'
                : `You keep ${summary.plan.name} until ${formatDate(summary.renewsAt)}, then move to ${target.name}.`}
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        {target && (
          <ResponsiveDialogBody>
            {isUpgrade ? (
              <p className="text-pretty text-muted-foreground">
                {isPreviewing || amountDueCents === undefined ? (
                  'Working out today’s charge…'
                ) : (
                  <>
                    You&apos;ll be charged{' '}
                    <span className="font-medium text-foreground">{formatPrice(amountDueCents)}</span> today, prorated
                    for the rest of this billing period.{' '}
                    {targetCoupon && hasPlanDiscount(target) && targetTerm
                      ? `Then ${formatPrice(effectivePriceCents(target))} a month ${targetTerm}${
                          couponDisplayName(targetCoupon) ? ` with ${couponDisplayName(targetCoupon)}` : ''
                        }, and ${formatPrice(target.priceCents)} a month after that.`
                      : `Then ${formatPrice(effectivePriceCents(target))} a month.`}
                  </>
                )}
              </p>
            ) : (
              <div className="grid gap-3 text-pretty text-muted-foreground">
                <p>
                  Anything you already have above the {target.name} limits stays, but you won&apos;t be able to add more
                  until you&apos;re back under them.
                </p>
                {toFree && currentDiscountLabel && (
                  <p>
                    You&apos;ll also lose your {currentDiscountName ? `${currentDiscountName} ` : ''}discount (
                    {currentDiscountLabel}).
                  </p>
                )}
              </div>
            )}
          </ResponsiveDialogBody>
        )}

        <ResponsiveDialogFooter stacked>
          <Button type="button" variant="outline" disabled={isSaving} onClick={() => onOpenChange(false)}>
            {toFree ? 'Keep my plan' : 'Not now'}
          </Button>
          <Button
            type="button"
            variant={toFree ? 'destructive' : 'default'}
            disabled={isSaving || (isUpgrade && amountDueCents === undefined)}
            onClick={confirm}
          >
            {isSaving ? (
              <Spinner className="size-4" />
            ) : isUpgrade ? (
              'Confirm upgrade'
            ) : toFree ? (
              'Cancel subscription'
            ) : (
              'Confirm change'
            )}
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
