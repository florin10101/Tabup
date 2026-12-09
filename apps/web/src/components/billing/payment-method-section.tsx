import { useEffect, useState } from 'react'
import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js'
import { loadStripe } from '@stripe/stripe-js'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogConfirm,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog'
import {
  removeCardRequest,
  saveCardRequest,
  startCardSetupRequest,
  usePaymentMethods,
  type SavedCard,
} from '@/lib/billing/use-billing'

const stripePromise = loadStripe(import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY ?? '')

const BRAND_LABELS: Record<string, string> = {
  amex: 'American Express',
  diners: 'Diners Club',
  discover: 'Discover',
  jcb: 'JCB',
  mastercard: 'Mastercard',
  unionpay: 'UnionPay',
  visa: 'Visa',
}

function cardLabel(card: SavedCard) {
  const brand = BRAND_LABELS[card.brand] || 'Card'
  return card.last4 ? `${brand} ending in ${card.last4}` : brand
}

function ChangeCardForm({ onSaved }: { onSaved: () => void }) {
  const stripe = useStripe()
  const elements = useElements()
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    if (!stripe || !elements || isSaving) return
    setIsSaving(true)
    setError(null)
    const result = await stripe.confirmSetup({
      elements,
      redirect: 'if_required',
      confirmParams: { return_url: window.location.href },
    })
    if (result.error) {
      setError(result.error.message || "Couldn't save this card.")
      setIsSaving(false)
      return
    }
    const paymentMethod = result.setupIntent?.payment_method
    const paymentMethodId = typeof paymentMethod === 'string' ? paymentMethod : paymentMethod?.id
    if (!paymentMethodId) {
      setError("Couldn't save this card.")
      setIsSaving(false)
      return
    }
    try {
      await saveCardRequest(paymentMethodId)
      toast.success('Card updated.')
      onSaved()
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Couldn't save this card.")
      setIsSaving(false)
    }
  }

  return (
    <>
      <ResponsiveDialogBody>
        <PaymentElement />
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
      </ResponsiveDialogBody>
      <ResponsiveDialogFooter>
        <ResponsiveDialogConfirm
          label="Save card"
          onClick={() => void save()}
          loading={isSaving}
          disabled={!stripe}
        />
      </ResponsiveDialogFooter>
    </>
  )
}

function ChangeCardDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [clientSecret, setClientSecret] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) {
      setClientSecret(null)
      setError(null)
      return
    }
    let cancelled = false
    startCardSetupRequest()
      .then((secret) => {
        if (!cancelled) setClientSecret(secret)
      })
      .catch((setupError) => {
        if (!cancelled) setError(setupError instanceof Error ? setupError.message : "Couldn't start card setup.")
      })
    return () => {
      cancelled = true
    }
  }, [open])

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent height="tall">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Change card</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            The card is saved by Stripe. Tab Up never stores the card number.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        {!clientSecret ? (
          <ResponsiveDialogBody>
            {error ? (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : (
              <div className="flex justify-center py-8">
                <Spinner className="size-6" />
              </div>
            )}
          </ResponsiveDialogBody>
        ) : (
          <Elements stripe={stripePromise} options={{ clientSecret }}>
            <ChangeCardForm onSaved={() => onOpenChange(false)} />
          </Elements>
        )}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}

export function PaymentMethodSection() {
  const { methods, error, isLoading, mutate } = usePaymentMethods()
  const [changeOpen, setChangeOpen] = useState(false)
  const [removeTarget, setRemoveTarget] = useState<SavedCard | null>(null)
  const [isRemoving, setIsRemoving] = useState(false)
  const card = methods[0] ?? null

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const secret = params.get('setup_intent_client_secret')
    if (!secret) return
    let cancelled = false
    ;(async () => {
      const stripe = await stripePromise
      if (!stripe || cancelled) return
      const { setupIntent } = await stripe.retrieveSetupIntent(secret)
      const paymentMethod = setupIntent?.payment_method
      const paymentMethodId = typeof paymentMethod === 'string' ? paymentMethod : paymentMethod?.id
      if (setupIntent?.status === 'succeeded' && paymentMethodId) {
        try {
          await saveCardRequest(paymentMethodId)
          toast.success('Card updated.')
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "Couldn't save this card.")
        }
      }
      if (cancelled) return
      const url = new URL(window.location.href)
      url.searchParams.delete('setup_intent')
      url.searchParams.delete('setup_intent_client_secret')
      url.searchParams.delete('redirect_status')
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
      await mutate()
    })()
    return () => {
      cancelled = true
    }
  }, [mutate])

  async function remove() {
    if (!removeTarget || isRemoving) return
    setIsRemoving(true)
    try {
      await removeCardRequest(removeTarget.id)
      toast.success('Card removed.')
      setRemoveTarget(null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't remove this card.")
    } finally {
      setIsRemoving(false)
    }
  }

  return (
    <section aria-label="Payment method" className="grid gap-3">
      <h2 className="px-1 text-sm text-muted-foreground">Payment method</h2>
      <div className="grid gap-4 rounded-lg border bg-card p-4">
        {isLoading ? (
          <div className="flex justify-center py-2">
            <Spinner className="size-5" />
          </div>
        ) : error ? (
          <p className="text-sm text-destructive">
            {error instanceof Error ? error.message : "Couldn't load your card."}
          </p>
        ) : card ? (
          <div className="grid gap-0.5">
            <p className="font-medium text-foreground">{cardLabel(card)}</p>
            {card.expMonth && card.expYear && (
              <p className="text-sm text-muted-foreground">
                Expires {String(card.expMonth).padStart(2, '0')}/{card.expYear}
              </p>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            No card is saved. The next payment will ask for one.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setChangeOpen(true)}>
            {card ? 'Change card' : 'Add card'}
          </Button>
          {card && (
            <Button type="button" variant="outline" size="sm" onClick={() => setRemoveTarget(card)}>
              Remove
            </Button>
          )}
        </div>
      </div>

      <ChangeCardDialog open={changeOpen} onOpenChange={setChangeOpen} />

      <ResponsiveDialog open={!!removeTarget} onOpenChange={(open) => !isRemoving && !open && setRemoveTarget(null)}>
        <ResponsiveDialogContent>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>Remove this card?</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>
              {removeTarget ? `${cardLabel(removeTarget)} will be deleted from Stripe. ` : ''}
              Tab Up does not keep a copy. The next payment will ask for a card again.
            </ResponsiveDialogDescription>
          </ResponsiveDialogHeader>
          <ResponsiveDialogFooter stacked>
            <Button type="button" variant="outline" disabled={isRemoving} onClick={() => setRemoveTarget(null)}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" disabled={isRemoving} onClick={() => void remove()}>
              {isRemoving ? <Spinner className="size-4" /> : 'Remove card'}
            </Button>
          </ResponsiveDialogFooter>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </section>
  )
}
