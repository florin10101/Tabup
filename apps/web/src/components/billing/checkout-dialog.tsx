import { useCallback } from 'react'
import { loadStripe } from '@stripe/stripe-js'
import { EmbeddedCheckout, EmbeddedCheckoutProvider } from '@stripe/react-stripe-js'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog'
import { couponDisplayName, couponTermLabel } from '@/components/billing/plan-coupon-details'
import { startCheckoutRequest, type PublicPlan } from '@/lib/billing/use-billing'
import { effectivePriceCents, formatPrice, hasPlanDiscount } from '@/lib/billing/plans'

function checkoutDescription(plan: PublicPlan): string {
  const finalCents = effectivePriceCents(plan)
  const coupon = plan.coupon
  if (coupon && hasPlanDiscount(plan)) {
    const term = couponTermLabel(coupon)
    const name = couponDisplayName(coupon)
    if (term) {
      const prefix = name ? `${name} discount: ` : ''
      return `${prefix}${formatPrice(finalCents)} a month ${term}, then ${formatPrice(plan.priceCents)} a month. Cancel or change plans any time.`
    }
    return `${formatPrice(finalCents)} a month, down from ${formatPrice(plan.priceCents)}. Cancel or change plans any time.`
  }
  return `${formatPrice(plan.priceCents)} a month. Cancel or change plans any time.`
}

const stripePromise = loadStripe(import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY ?? '')

interface CheckoutDialogProps {
  plan: PublicPlan | null
  onOpenChange: (open: boolean) => void
  onComplete: (plan: PublicPlan) => void
}

export function CheckoutDialog({ plan, onOpenChange, onComplete }: CheckoutDialogProps) {
  const planId = plan?.id
  const fetchClientSecret = useCallback(() => {
    if (!planId || planId === 'free') return Promise.reject(new Error('No plan selected'))
    return startCheckoutRequest(planId)
  }, [planId])

  return (
    <ResponsiveDialog open={!!plan} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent height="full" size="wide">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>{plan ? `Upgrade to ${plan.name}` : 'Upgrade'}</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            {plan ? checkoutDescription(plan) : ''}
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        {plan && (
          <ResponsiveDialogBody>
            <EmbeddedCheckoutProvider
              key={plan.id}
              stripe={stripePromise}
              options={{ fetchClientSecret, onComplete: () => onComplete(plan) }}
            >
              <EmbeddedCheckout />
            </EmbeddedCheckoutProvider>
          </ResponsiveDialogBody>
        )}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
