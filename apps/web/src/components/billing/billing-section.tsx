import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { CheckoutDialog } from '@/components/billing/checkout-dialog'
import { PaymentMethodSection } from '@/components/billing/payment-method-section'
import { ChangePlanDialog } from '@/components/billing/change-plan-dialog'
import { CurrentPlanCard } from '@/components/billing/current-plan-card'
import { PlanCard, type PlanCardAction } from '@/components/billing/plan-card'
import { comparePlans } from '@/lib/billing/plans'
import {
  finalizeCheckoutRequest,
  openBillingPortalRequest,
  undoPendingChangeRequest,
  useBillingSummary,
  usePlans,
  type PublicPlan,
} from '@/lib/billing/use-billing'

export function BillingSection() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { summary, isLoading } = useBillingSummary()
  const { plans } = usePlans()
  const [checkoutPlan, setCheckoutPlan] = useState<PublicPlan | null>(null)
  const [changeTarget, setChangeTarget] = useState<PublicPlan | null>(null)
  const [isOpeningPortal, setIsOpeningPortal] = useState(false)
  const [isUndoing, setIsUndoing] = useState(false)

  useEffect(() => {
    const requestedPlanId = searchParams.get('plan')
    if (!requestedPlanId || !summary || plans.length === 0) return
    const nextParams = new URLSearchParams(searchParams)
    nextParams.delete('plan')
    setSearchParams(nextParams, { replace: true })
    const requestedPlan = plans.find((plan) => plan.id === requestedPlanId)
    if (!requestedPlan || requestedPlan.id === summary.planId) return
    if (summary.planId === 'free') setCheckoutPlan(requestedPlan)
    else setChangeTarget(requestedPlan)
  }, [plans, searchParams, setSearchParams, summary])

  if (isLoading || !summary || plans.length === 0) {
    return (
      <div className="flex justify-center py-12">
        <Spinner className="size-6" />
      </div>
    )
  }

  const isFree = summary.planId === 'free'
  async function openPortal() {
    setIsOpeningPortal(true)
    try {
      window.location.assign(await openBillingPortalRequest())
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Couldn’t open billing management.')
      setIsOpeningPortal(false)
    }
  }

  async function undoPending() {
    setIsUndoing(true)
    try {
      await undoPendingChangeRequest()
      toast.success('Your plan will stay as it is.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Couldn’t undo that change.')
    } finally {
      setIsUndoing(false)
    }
  }

  function actionFor(plan: PublicPlan): PlanCardAction {
    if (plan.id === summary!.planId) return 'current'
    return comparePlans(plan.id, summary!.planId) > 0 ? 'upgrade' : 'downgrade'
  }

  function select(plan: PublicPlan) {
    if (isFree) setCheckoutPlan(plan)
    else setChangeTarget(plan)
  }

  return (
    <div className="grid gap-8">
      <CurrentPlanCard
        summary={summary}
        plans={plans}
        onCancel={() => setChangeTarget(plans.find((plan) => plan.id === 'free') ?? null)}
        onUndoPending={undoPending}
        isUndoing={isUndoing}
      />

      <section aria-label="Plans" className="grid gap-3">
        <h2 className="px-1 text-sm text-muted-foreground">Plans</h2>
        {plans.map((plan) => (
          <PlanCard key={plan.id} plan={plan} action={actionFor(plan)} onSelect={() => select(plan)} />
        ))}
      </section>

      {summary.hasStripeCustomer && <PaymentMethodSection />}

      {summary.hasStripeCustomer && (
        <section aria-label="Invoices" className="grid gap-2">
          <Button type="button" variant="outline" className="w-full" disabled={isOpeningPortal} onClick={openPortal}>
            {isOpeningPortal ? <Spinner className="size-4" /> : 'Invoices'}
          </Button>
        </section>
      )}

      <CheckoutDialog
        plan={checkoutPlan}
        onOpenChange={(open) => !open && setCheckoutPlan(null)}
        onComplete={async (plan) => {
          setCheckoutPlan(null)
          try {
            await finalizeCheckoutRequest()
            toast.success(`You're now on ${plan.name}.`)
          } catch {
            toast.success('Payment received. Your plan will update in a moment.')
          }
        }}
      />

      <ChangePlanDialog
        target={changeTarget}
        summary={summary}
        onOpenChange={(open) => !open && setChangeTarget(null)}
      />
    </div>
  )
}
