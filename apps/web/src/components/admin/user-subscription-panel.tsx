import { useEffect, useState } from 'react'
import { auth } from '@/lib/firebase'
import { formatPrice, type BillingSummary } from '@/lib/billing/plans'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

interface AssignablePackage {
  id: string
  name: string
  priceCents: number
  hidden?: boolean
  stripePriceId: string | null
}

type PendingAction =
  | { type: 'manual' }
  | { type: 'stripe' }
  | { type: 'cancel'; when: 'now' | 'period_end' }

async function adminRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const user = auth.currentUser
  if (!user) throw new Error('Your administrator session has ended. Please sign in again.')
  const token = await user.getIdToken()
  const response = await fetch(path, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...options.headers,
    },
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.error || 'Unable to update this subscription.')
  return body as T
}

function endOfLocalDay(value: string): string | null {
  if (!value) return null
  const [year, month, day] = value.split('-').map((part) => Number(part))
  if (!year || !month || !day) return null
  const date = new Date(year, month - 1, day, 23, 59, 59)
  if (Number.isNaN(date.getTime())) return null
  return date.toISOString()
}

function packageLabel(pkg: AssignablePackage) {
  const price = pkg.priceCents === 0 ? 'Free' : `${formatPrice(pkg.priceCents)} / month`
  return `${pkg.name} · ${price}${pkg.hidden ? ' · Hidden' : ''}`
}

export function UserSubscriptionPanel({
  uid,
  summary,
  onUpdated,
}: {
  uid: string
  summary: BillingSummary
  onUpdated: (summary: BillingSummary) => void
}) {
  const [packages, setPackages] = useState<AssignablePackage[]>([])
  const [packagesError, setPackagesError] = useState<string | null>(null)
  const [planId, setPlanId] = useState(summary.planId)
  const [endsOn, setEndsOn] = useState('')
  const [pending, setPending] = useState<PendingAction | null>(null)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    setPlanId(summary.planId)
    setEndsOn('')
    setNotice(null)
    setError(null)
  }, [uid, summary.planId])

  useEffect(() => {
    let cancelled = false
    adminRequest<{ packages: AssignablePackage[] }>('/api/admin/packages')
      .then((data) => { if (!cancelled) setPackages(data.packages) })
      .catch((loadError) => {
        if (!cancelled) setPackagesError(loadError instanceof Error ? loadError.message : 'Failed to load packages.')
      })
    return () => { cancelled = true }
  }, [])

  const options = packages.length > 0
    ? packages
    : [{
      id: summary.planId,
      name: summary.plan.name,
      priceCents: summary.plan.priceCents,
      hidden: summary.plan.hidden,
      stripePriceId: null,
    }]
  const selected = options.find((pkg) => pkg.id === planId) ?? options[0]
  const selectedId = selected?.id ?? planId
  const hasStripeSubscription = summary.hasStripeSubscription === true
  const sameBilledPlan = summary.planId === selectedId && summary.managedBy !== 'admin'
  const canBill = !!selected
    && selected.id !== 'free'
    && !!selected.stripePriceId
    && hasStripeSubscription
    && !sameBilledPlan
  const canAssign = !!selected && selected.id !== 'free'
  const canCancel = summary.planId !== 'free' || hasStripeSubscription
  const canCancelLater = hasStripeSubscription || (summary.managedBy === 'admin' && !!summary.renewsAt)

  const confirm = async () => {
    if (!pending || working) return
    setWorking(true)
    setError(null)
    try {
      const path = pending.type === 'cancel'
        ? `/api/admin/users/${encodeURIComponent(uid)}/subscription/cancel`
        : `/api/admin/users/${encodeURIComponent(uid)}/subscription`
      const body = pending.type === 'cancel'
        ? { when: pending.when }
        : {
          planId: selectedId,
          mode: pending.type,
          endsAt: pending.type === 'manual' ? endOfLocalDay(endsOn) : null,
        }
      const result = await adminRequest<{ billing: BillingSummary }>(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      onUpdated(result.billing)
      setNotice(pending.type === 'cancel'
        ? pending.when === 'now'
          ? 'Subscription canceled. This user is on Free.'
          : 'Subscription set to cancel at the end of the current period.'
        : pending.type === 'stripe'
          ? `Billed plan changed to ${selected?.name ?? 'the selected package'}.`
          : `${selected?.name ?? 'Package'} assigned without a charge.`)
      setPending(null)
      setEndsOn('')
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'Unable to update this subscription.')
    } finally {
      setWorking(false)
    }
  }

  const endsLabel = endsOn
    ? new Date(`${endsOn}T00:00:00`).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })
    : null

  return (
    <section aria-label="Manage subscription" className="space-y-4 rounded-xl border bg-muted/20 p-4">
      <div>
        <h3 className="text-sm font-medium text-foreground">Manage subscription</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Assign a custom or hidden package, change the billed plan, or cancel this subscription.
        </p>
      </div>

      {summary.managedBy === 'admin' && (
        <div className="text-sm text-foreground">
          <p>
            An administrator assigned this package, so the customer is not billed.
            {summary.renewsAt ? '' : ' Access continues until you cancel it.'}
          </p>
          {summary.assignedBy && (
            <p className="mt-1 break-all text-xs text-muted-foreground">Assigned by {summary.assignedBy}</p>
          )}
        </div>
      )}

      {packagesError && <Alert variant="destructive"><AlertDescription>{packagesError}</AlertDescription></Alert>}
      {notice && <Alert><AlertDescription>{notice}</AlertDescription></Alert>}
      {error && !pending && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor="admin-plan">Package</Label>
          <Select value={selectedId} onValueChange={setPlanId}>
            <SelectTrigger id="admin-plan" className="w-full">
              <SelectValue placeholder="Choose a package" />
            </SelectTrigger>
            <SelectContent>
              {options.map((pkg) => (
                <SelectItem key={pkg.id} value={pkg.id}>{packageLabel(pkg)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="admin-plan-end">Access end date</Label>
          <Input
            id="admin-plan-end"
            type="date"
            value={endsOn}
            onChange={(event) => setEndsOn(event.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            Used when assigning without charging. Leave blank to keep access until you cancel it.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={!canAssign || working} onClick={() => { setError(null); setPending({ type: 'manual' }) }}>
          Assign without charging
        </Button>
        <Button type="button" variant="outline" disabled={!canBill || working} onClick={() => { setError(null); setPending({ type: 'stripe' }) }}>
          Change billed plan
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={!canCancel || !canCancelLater || summary.cancelAtPeriodEnd || working}
          onClick={() => { setError(null); setPending({ type: 'cancel', when: 'period_end' }) }}
        >
          Cancel at period end
        </Button>
        <Button
          type="button"
          variant="destructive"
          disabled={!canCancel || working}
          onClick={() => { setError(null); setPending({ type: 'cancel', when: 'now' }) }}
        >
          Cancel immediately
        </Button>
      </div>
      {selected && selected.id !== 'free' && !canBill && (
        <p className="text-xs text-muted-foreground">
          {sameBilledPlan
            ? 'This user is already billed on that package. Assigning it again grants access and cancels the Stripe subscription.'
            : !selected.stripePriceId
              ? 'This package has no Stripe price. Assign it without charging.'
              : !hasStripeSubscription
                ? 'This user has no billed subscription yet. Assign the package without charging.'
                : 'Choose a different package to change the billed plan.'}
        </p>
      )}

      <Dialog open={!!pending} onOpenChange={(open) => { if (!open && !working) setPending(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {pending?.type === 'manual' && `Assign ${selected?.name ?? 'package'} without charging?`}
              {pending?.type === 'stripe' && `Change the billed plan to ${selected?.name ?? 'this package'}?`}
              {pending?.type === 'cancel' && pending.when === 'now' && 'Cancel this subscription now?'}
              {pending?.type === 'cancel' && pending.when === 'period_end' && 'Cancel at the end of the period?'}
            </DialogTitle>
            <DialogDescription>
              {pending?.type === 'manual' && (
                endsLabel
                  ? `${selected?.name ?? 'This package'} is granted with no charge, and access ends on ${endsLabel}. A current Stripe subscription is canceled immediately.`
                  : `${selected?.name ?? 'This package'} is granted with no charge, and access continues until an administrator cancels it. A current Stripe subscription is canceled immediately.`
              )}
              {pending?.type === 'stripe' && `Stripe updates the subscription to ${selected?.name ?? 'this package'} and invoices the prorated difference on the customer's card.`}
              {pending?.type === 'cancel' && pending.when === 'now' && 'Paid access ends now and the user moves to Free. A Stripe subscription is canceled immediately.'}
              {pending?.type === 'cancel' && pending.when === 'period_end' && 'Paid access continues until the current period ends, then the user moves to Free.'}
            </DialogDescription>
          </DialogHeader>
          {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={working} onClick={() => setPending(null)}>Back</Button>
            <Button
              type="button"
              variant={pending?.type === 'cancel' && pending.when === 'now' ? 'destructive' : 'default'}
              disabled={working}
              onClick={() => void confirm()}
            >
              {working ? 'Working…' : 'Confirm'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
