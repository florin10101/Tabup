import { useEffect, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { auth } from '@/lib/firebase'
import { formatPrice } from '@/lib/billing/plans'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { Spinner } from '@/components/ui/spinner'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

interface AdminCoupon {
  id: string
  name: string | null
  percentOff: number | null
  amountOffCents: number | null
  currency: string | null
  duration: string | null
  durationInMonths: number | null
  maxRedemptions: number | null
  timesRedeemed: number
  redeemBy: string | null
  valid: boolean | null
  createdAt: string | null
}

interface PromoCode {
  id: string
  code: string
  active: boolean
  maxRedemptions: number | null
  timesRedeemed: number
  expiresAt: string | null
  firstTimeTransaction: boolean
  createdAt: string | null
}

type DiscountType = 'percent' | 'amount'
type DurationType = 'once' | 'repeating' | 'forever'

interface CouponForm {
  name: string
  discountType: DiscountType
  percentOff: string
  amountOff: string
  duration: DurationType
  durationInMonths: string
  maxRedemptions: string
  redeemBy: string
}

interface PromoForm {
  code: string
  maxRedemptions: string
  expiresAt: string
  firstTimeTransaction: boolean
}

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
  if (!response.ok) throw new Error(body.error || 'Unable to complete this request.')
  return body as T
}

function blankCouponForm(): CouponForm {
  return {
    name: '',
    discountType: 'percent',
    percentOff: '20',
    amountOff: '',
    duration: 'once',
    durationInMonths: '3',
    maxRedemptions: '',
    redeemBy: '',
  }
}

function blankPromoForm(): PromoForm {
  return {
    code: '',
    maxRedemptions: '',
    expiresAt: '',
    firstTimeTransaction: false,
  }
}

function dollarsToCents(value: string): number | null {
  const trimmed = value.trim()
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null
  return Math.round(Number(trimmed) * 100)
}

function whole(value: string): number | null {
  if (!/^\d+$/.test(value.trim())) return null
  return Number(value.trim())
}

function discountLabel(coupon: Pick<AdminCoupon, 'percentOff' | 'amountOffCents'>): string {
  if (coupon.percentOff != null) return `${coupon.percentOff}% off`
  if (coupon.amountOffCents != null) return `${formatPrice(coupon.amountOffCents)} off`
  return '—'
}

function durationLabel(coupon: Pick<AdminCoupon, 'duration' | 'durationInMonths'>): string {
  if (coupon.duration === 'once') return 'Once'
  if (coupon.duration === 'forever') return 'Forever'
  if (coupon.duration === 'repeating') {
    const months = coupon.durationInMonths
    return months == null ? 'Repeating' : `${months} month${months === 1 ? '' : 's'}`
  }
  return '—'
}

function formatDate(value: string | null): string {
  if (!value) return 'None'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

export function CouponsManager() {
  const [coupons, setCoupons] = useState<AdminCoupon[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [selected, setSelected] = useState<AdminCoupon | null>(null)
  const [promoCodes, setPromoCodes] = useState<PromoCode[]>([])
  const [promosLoading, setPromosLoading] = useState(false)

  const [couponEditorOpen, setCouponEditorOpen] = useState(false)
  const [couponForm, setCouponForm] = useState<CouponForm>(blankCouponForm)
  const [promoEditorOpen, setPromoEditorOpen] = useState(false)
  const [promoForm, setPromoForm] = useState<PromoForm>(blankPromoForm)
  const [pending, setPending] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<AdminCoupon | null>(null)

  const loadCoupons = async () => {
    setIsLoading(true)
    setError(null)
    try {
      const data = await adminRequest<{ coupons: AdminCoupon[] }>('/api/admin/coupons')
      setCoupons(data.coupons)
      if (selected) {
        const refreshed = data.coupons.find((item) => item.id === selected.id) || null
        setSelected(refreshed)
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Failed to load coupons.')
    } finally {
      setIsLoading(false)
    }
  }

  const loadPromoCodes = async (couponId: string) => {
    setPromosLoading(true)
    setError(null)
    try {
      const data = await adminRequest<{ promoCodes: PromoCode[] }>(
        `/api/admin/coupons/${encodeURIComponent(couponId)}/promo-codes`,
      )
      setPromoCodes(data.promoCodes)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Failed to load promo codes.')
      setPromoCodes([])
    } finally {
      setPromosLoading(false)
    }
  }

  useEffect(() => {
    void loadCoupons()
  }, [])

  const openCoupon = async (coupon: AdminCoupon) => {
    setSelected(coupon)
    setNotice(null)
    setError(null)
    await loadPromoCodes(coupon.id)
  }

  const saveCoupon = async () => {
    if (pending) return
    if (!couponForm.name.trim()) {
      setFormError('Enter a name for this coupon.')
      return
    }

    let percentOff: number | undefined
    let amountOffCents: number | undefined
    if (couponForm.discountType === 'percent') {
      const value = whole(couponForm.percentOff)
      if (value == null || value < 1 || value > 100) {
        setFormError('Percent off must be a whole number from 1 to 100.')
        return
      }
      percentOff = value
    } else {
      const cents = dollarsToCents(couponForm.amountOff)
      if (cents == null || cents < 1) {
        setFormError('Enter a fixed amount like 5.00.')
        return
      }
      amountOffCents = cents
    }

    let durationInMonths: number | undefined
    if (couponForm.duration === 'repeating') {
      const months = whole(couponForm.durationInMonths)
      if (months == null || months < 1 || months > 36) {
        setFormError('Duration in months must be from 1 to 36.')
        return
      }
      durationInMonths = months
    }

    let maxRedemptions: number | undefined
    if (couponForm.maxRedemptions.trim()) {
      const value = whole(couponForm.maxRedemptions)
      if (value == null || value < 1) {
        setFormError('Max redemptions must be a whole number of at least 1.')
        return
      }
      maxRedemptions = value
    }

    let redeemBy: string | undefined
    if (couponForm.redeemBy.trim()) {
      const date = new Date(couponForm.redeemBy)
      if (Number.isNaN(date.getTime()) || date.getTime() <= Date.now()) {
        setFormError('Redeem-by date must be in the future.')
        return
      }
      redeemBy = date.toISOString()
    }

    setPending(true)
    setFormError(null)
    try {
      await adminRequest('/api/admin/coupons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: couponForm.name.trim(),
          duration: couponForm.duration,
          durationInMonths,
          percentOff,
          amountOffCents,
          maxRedemptions,
          redeemBy,
        }),
      })
      setNotice('Coupon created. Open it to add promo codes.')
      setCouponEditorOpen(false)
      setCouponForm(blankCouponForm())
      await loadCoupons()
    } catch (saveError) {
      setFormError(saveError instanceof Error ? saveError.message : 'This coupon could not be saved.')
    } finally {
      setPending(false)
    }
  }

  const savePromoCode = async () => {
    if (!selected || pending) return
    const code = promoForm.code.trim().toUpperCase()
    if (!/^[A-Z0-9][A-Z0-9-]{0,39}$/.test(code)) {
      setFormError('Use letters, numbers, or hyphens (40 characters or fewer).')
      return
    }

    let maxRedemptions: number | undefined
    if (promoForm.maxRedemptions.trim()) {
      const value = whole(promoForm.maxRedemptions)
      if (value == null || value < 1) {
        setFormError('Max redemptions must be a whole number of at least 1.')
        return
      }
      maxRedemptions = value
    }

    let expiresAt: string | undefined
    if (promoForm.expiresAt.trim()) {
      const date = new Date(promoForm.expiresAt)
      if (Number.isNaN(date.getTime()) || date.getTime() <= Date.now()) {
        setFormError('Expiration must be a future date.')
        return
      }
      expiresAt = date.toISOString()
    }

    setPending(true)
    setFormError(null)
    try {
      await adminRequest(`/api/admin/coupons/${encodeURIComponent(selected.id)}/promo-codes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          maxRedemptions,
          expiresAt,
          firstTimeTransaction: promoForm.firstTimeTransaction,
        }),
      })
      setNotice(`${code} was added to this coupon.`)
      setPromoEditorOpen(false)
      setPromoForm(blankPromoForm())
      await loadPromoCodes(selected.id)
    } catch (saveError) {
      setFormError(saveError instanceof Error ? saveError.message : 'This promo code could not be saved.')
    } finally {
      setPending(false)
    }
  }

  const removeCoupon = async () => {
    if (!deleteTarget || pending) return
    setPending(true)
    setFormError(null)
    const removed = deleteTarget
    try {
      await adminRequest(`/api/admin/coupons/${encodeURIComponent(removed.id)}`, { method: 'DELETE' })
      setNotice(`${removed.name || removed.id} was deleted.`)
      setDeleteTarget(null)
      if (selected?.id === removed.id) {
        setSelected(null)
        setPromoCodes([])
      }
      await loadCoupons()
    } catch (deleteError) {
      setFormError(deleteError instanceof Error ? deleteError.message : 'This coupon could not be deleted.')
    } finally {
      setPending(false)
    }
  }

  const setActive = async (promo: PromoCode, active: boolean) => {
    if (!selected || togglingId || pending) return
    setTogglingId(promo.id)
    setError(null)
    try {
      await adminRequest(`/api/admin/promo-codes/${encodeURIComponent(promo.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active }),
      })
      setNotice(`${promo.code} was ${active ? 'activated' : 'deactivated'}.`)
      await loadPromoCodes(selected.id)
    } catch (toggleError) {
      setError(toggleError instanceof Error ? toggleError.message : 'This promo code could not be updated.')
    } finally {
      setTogglingId(null)
    }
  }

  const deleteDialog = (
    <Dialog
      open={!!deleteTarget}
      onOpenChange={(open) => {
        if (!open && !pending) {
          setDeleteTarget(null)
          setFormError(null)
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete {deleteTarget?.name || deleteTarget?.id}?</DialogTitle>
          <DialogDescription>
            This deletes the coupon and its promo codes. Customers who already redeemed it keep that discount, but the code can no longer be used at checkout.
          </DialogDescription>
        </DialogHeader>
        {formError && (
          <Alert variant="destructive">
            <AlertDescription>{formError}</AlertDescription>
          </Alert>
        )}
        <DialogFooter>
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => {
              setDeleteTarget(null)
              setFormError(null)
            }}
          >
            Cancel
          </Button>
          <Button variant="destructive" disabled={pending} onClick={() => void removeCoupon()}>
            {pending ? 'Deleting…' : 'Delete coupon'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )

  if (selected) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <Button
              variant="ghost"
              size="sm"
              className="mb-3 -ml-2 h-8 gap-1 px-2 text-muted-foreground"
              onClick={() => {
                setSelected(null)
                setPromoCodes([])
                setError(null)
              }}
            >
              <ArrowLeft className="size-4" />
              All coupons
            </Button>
            <h1 className="text-2xl font-semibold">{selected.name || selected.id}</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {discountLabel(selected)} · {durationLabel(selected)}
              {selected.valid === false ? ' · Invalid' : ''}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setFormError(null)
                setDeleteTarget(selected)
              }}
            >
              Delete
            </Button>
            <Button
              disabled={selected.valid === false}
              onClick={() => {
                setFormError(null)
                setPromoForm(blankPromoForm())
                setPromoEditorOpen(true)
              }}
            >
              Add promo code
            </Button>
          </div>
        </div>

        {notice && (
          <Alert className="mb-4">
            <AlertDescription>{notice}</AlertDescription>
          </Alert>
        )}
        {error && (
          <Alert variant="destructive" className="mb-4">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <Card className="mb-6 shadow-none">
          <CardContent className="grid gap-3 px-6 py-5 text-sm sm:grid-cols-3">
            <div>
              <div className="text-muted-foreground">Coupon id</div>
              <div className="mt-0.5 font-medium break-all">{selected.id}</div>
            </div>
            <div>
              <div className="text-muted-foreground">Redemptions</div>
              <div className="mt-0.5 font-medium">
                {selected.timesRedeemed.toLocaleString()}
                {selected.maxRedemptions != null ? ` / ${selected.maxRedemptions.toLocaleString()}` : ''}
              </div>
            </div>
            <div>
              <div className="text-muted-foreground">Redeem by</div>
              <div className="mt-0.5 font-medium">{formatDate(selected.redeemBy)}</div>
            </div>
          </CardContent>
        </Card>

        <Card className="shadow-none">
          <CardContent className="px-0">
            {promosLoading ? (
              <div className="flex justify-center py-16">
                <Spinner className="size-6" />
              </div>
            ) : promoCodes.length === 0 ? (
              <p className="px-6 py-12 text-center text-sm text-muted-foreground">
                No promo codes on this coupon yet. Add one for customers to enter at checkout.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Code</TableHead>
                      <TableHead>Redemptions</TableHead>
                      <TableHead>Expires</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {promoCodes.map((promo) => (
                      <TableRow key={promo.id}>
                        <TableCell className="align-top whitespace-nowrap">
                          <div className="font-medium">{promo.code}</div>
                          {promo.firstTimeTransaction && (
                            <div className="text-xs text-muted-foreground">First-time only</div>
                          )}
                        </TableCell>
                        <TableCell className="align-top whitespace-nowrap text-sm text-muted-foreground">
                          {promo.timesRedeemed.toLocaleString()}
                          {promo.maxRedemptions != null ? ` / ${promo.maxRedemptions.toLocaleString()}` : ''}
                        </TableCell>
                        <TableCell className="align-top whitespace-nowrap text-sm text-muted-foreground">
                          {formatDate(promo.expiresAt)}
                        </TableCell>
                        <TableCell className="align-top whitespace-nowrap text-sm">
                          {promo.active ? 'Active' : 'Inactive'}
                        </TableCell>
                        <TableCell className="align-top text-right">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={togglingId === promo.id}
                            onClick={() => void setActive(promo, !promo.active)}
                          >
                            {togglingId === promo.id
                              ? 'Updating…'
                              : promo.active
                                ? 'Deactivate'
                                : 'Activate'}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>

        <Dialog open={promoEditorOpen} onOpenChange={(open) => { if (!open && !pending) setPromoEditorOpen(false) }}>
          <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Add promo code</DialogTitle>
              <DialogDescription>
                Creates a customer-facing code for {selected.name || 'this coupon'} ({discountLabel(selected)}).
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4">
              <div className="grid gap-2">
                <Label htmlFor="promo-code">Code</Label>
                <Input
                  id="promo-code"
                  value={promoForm.code}
                  onChange={(event) => setPromoForm({ ...promoForm, code: event.target.value.toUpperCase() })}
                  placeholder="SAVE20"
                  autoCapitalize="characters"
                />
                <p className="text-xs text-muted-foreground">Letters, numbers, or hyphens.</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="promo-max">Max redemptions</Label>
                  <Input
                    id="promo-max"
                    inputMode="numeric"
                    value={promoForm.maxRedemptions}
                    onChange={(event) => setPromoForm({ ...promoForm, maxRedemptions: event.target.value })}
                    placeholder="Optional"
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="promo-expires">Expires</Label>
                  <Input
                    id="promo-expires"
                    type="datetime-local"
                    value={promoForm.expiresAt}
                    onChange={(event) => setPromoForm({ ...promoForm, expiresAt: event.target.value })}
                  />
                </div>
              </div>
              <label className="flex items-start gap-2 text-sm">
                <Checkbox
                  className="mt-0.5"
                  checked={promoForm.firstTimeTransaction}
                  onCheckedChange={(checked) => setPromoForm({ ...promoForm, firstTimeTransaction: checked === true })}
                />
                <span>
                  <span className="block">First-time customers only</span>
                  <span className="block text-muted-foreground">
                    Restricts the code to customers who have never subscribed before.
                  </span>
                </span>
              </label>
              {formError && (
                <Alert variant="destructive">
                  <AlertDescription>{formError}</AlertDescription>
                </Alert>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" disabled={pending} onClick={() => setPromoEditorOpen(false)}>Cancel</Button>
              <Button disabled={pending} onClick={() => void savePromoCode()}>
                {pending ? 'Creating…' : 'Create promo code'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        {deleteDialog}
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Coupons</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Coupons define the discount. Open a coupon to add customer-facing promo codes for checkout.
            Coupons created in Stripe also appear here.
          </p>
        </div>
        <Button
          onClick={() => {
            setFormError(null)
            setCouponForm(blankCouponForm())
            setCouponEditorOpen(true)
          }}
        >
          Add coupon
        </Button>
      </div>

      {notice && (
        <Alert className="mb-4">
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}
      {error && (
        <Alert variant="destructive" className="mb-4">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <Card className="shadow-none">
        <CardContent className="px-0">
          {isLoading ? (
            <div className="flex justify-center py-16">
              <Spinner className="size-6" />
            </div>
          ) : coupons.length === 0 ? (
            <p className="px-6 py-12 text-center text-sm text-muted-foreground">
              No coupons yet. Add one, then create promo codes customers can enter at checkout.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Coupon</TableHead>
                    <TableHead>Discount</TableHead>
                    <TableHead>Duration</TableHead>
                    <TableHead>Redemptions</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {coupons.map((coupon) => (
                    <TableRow key={coupon.id}>
                      <TableCell className="align-top whitespace-nowrap">
                        <div className="font-medium">{coupon.name || coupon.id}</div>
                        <div className="text-xs text-muted-foreground">{coupon.id}</div>
                      </TableCell>
                      <TableCell className="align-top whitespace-nowrap">
                        {discountLabel(coupon)}
                      </TableCell>
                      <TableCell className="align-top whitespace-nowrap text-sm text-muted-foreground">
                        {durationLabel(coupon)}
                      </TableCell>
                      <TableCell className="align-top whitespace-nowrap text-sm text-muted-foreground">
                        {coupon.timesRedeemed.toLocaleString()}
                        {coupon.maxRedemptions != null ? ` / ${coupon.maxRedemptions.toLocaleString()}` : ''}
                      </TableCell>
                      <TableCell className="align-top whitespace-nowrap text-sm">
                        {coupon.valid === false ? 'Invalid' : 'Valid'}
                      </TableCell>
                      <TableCell className="align-top text-right">
                        <div className="flex justify-end gap-2">
                          <Button variant="outline" size="sm" onClick={() => void openCoupon(coupon)}>
                            Promo codes
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setFormError(null)
                              setDeleteTarget(coupon)
                            }}
                          >
                            Delete
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={couponEditorOpen} onOpenChange={(open) => { if (!open && !pending) setCouponEditorOpen(false) }}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Add coupon</DialogTitle>
            <DialogDescription>
              Defines the discount. After saving, open the coupon to add one or more promo codes.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="coupon-name">Name</Label>
              <Input
                id="coupon-name"
                value={couponForm.name}
                onChange={(event) => setCouponForm({ ...couponForm, name: event.target.value })}
                placeholder="20% off first month"
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label>Discount type</Label>
                <Select
                  value={couponForm.discountType}
                  onValueChange={(value: DiscountType) => setCouponForm({ ...couponForm, discountType: value })}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="percent">Percent off</SelectItem>
                    <SelectItem value="amount">Fixed amount off</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {couponForm.discountType === 'percent' ? (
                <div className="grid gap-2">
                  <Label htmlFor="coupon-percent">Percent</Label>
                  <Input
                    id="coupon-percent"
                    inputMode="numeric"
                    value={couponForm.percentOff}
                    onChange={(event) => setCouponForm({ ...couponForm, percentOff: event.target.value })}
                    placeholder="20"
                  />
                </div>
              ) : (
                <div className="grid gap-2">
                  <Label htmlFor="coupon-amount">Amount (USD)</Label>
                  <Input
                    id="coupon-amount"
                    inputMode="decimal"
                    value={couponForm.amountOff}
                    onChange={(event) => setCouponForm({ ...couponForm, amountOff: event.target.value })}
                    placeholder="5.00"
                  />
                </div>
              )}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label>Duration</Label>
                <Select
                  value={couponForm.duration}
                  onValueChange={(value: DurationType) => setCouponForm({ ...couponForm, duration: value })}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="once">Once</SelectItem>
                    <SelectItem value="repeating">Repeating</SelectItem>
                    <SelectItem value="forever">Forever</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {couponForm.duration === 'repeating' && (
                <div className="grid gap-2">
                  <Label htmlFor="coupon-months">Months</Label>
                  <Input
                    id="coupon-months"
                    inputMode="numeric"
                    value={couponForm.durationInMonths}
                    onChange={(event) => setCouponForm({ ...couponForm, durationInMonths: event.target.value })}
                    placeholder="3"
                  />
                </div>
              )}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="coupon-max">Max redemptions</Label>
                <Input
                  id="coupon-max"
                  inputMode="numeric"
                  value={couponForm.maxRedemptions}
                  onChange={(event) => setCouponForm({ ...couponForm, maxRedemptions: event.target.value })}
                  placeholder="Optional"
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="coupon-redeem-by">Redeem by</Label>
                <Input
                  id="coupon-redeem-by"
                  type="datetime-local"
                  value={couponForm.redeemBy}
                  onChange={(event) => setCouponForm({ ...couponForm, redeemBy: event.target.value })}
                />
              </div>
            </div>
            {formError && (
              <Alert variant="destructive">
                <AlertDescription>{formError}</AlertDescription>
              </Alert>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={pending} onClick={() => setCouponEditorOpen(false)}>Cancel</Button>
            <Button disabled={pending} onClick={() => void saveCoupon()}>
              {pending ? 'Creating…' : 'Create coupon'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {deleteDialog}
    </div>
  )
}
