import { useEffect, useState } from 'react'
import { CircleHelp } from 'lucide-react'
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
import { Spinner } from '@/components/ui/spinner'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

interface PackageLimits {
  aiScansPerMonth: number
  activeSignals: number
  signalCreationsPerMonth: number
  assistantInputTokensPerMonth: number
  assistantOutputTokensPerMonth: number
  assistantInputDailyPercent: number
  assistantOutputDailyPercent: number
  semanticSearchesPerMonth: number
}

interface AdminPackage {
  id: string
  name: string
  priceCents: number
  sortOrder: number
  popular: boolean
  hidden?: boolean
  features: string[]
  limits: PackageLimits
  stripePriceId: string | null
  promoCode?: string | null
}

interface PackageForm {
  id: string
  name: string
  price: string
  sortOrder: string
  popular: boolean
  hidden: boolean
  promoCode: string
  features: string
  aiScansPerMonth: string
  activeSignals: string
  signalCreationsPerMonth: string
  assistantInputTokensPerMonth: string
  assistantOutputTokensPerMonth: string
  assistantInputDailyPercent: string
  assistantOutputDailyPercent: string
  semanticSearchesPerMonth: string
}

const LIMIT_FIELDS: { key: keyof PackageLimits; label: string }[] = [
  { key: 'aiScansPerMonth', label: 'AI scans / month' },
  { key: 'activeSignals', label: 'Active Signals' },
  { key: 'signalCreationsPerMonth', label: 'Signal creations / month' },
  { key: 'semanticSearchesPerMonth', label: 'Deep searches / month' },
  { key: 'assistantInputTokensPerMonth', label: 'Assistant input tokens / month' },
  { key: 'assistantOutputTokensPerMonth', label: 'Assistant output tokens / month' },
]

const PERCENT_FIELDS: {
  key: 'assistantInputDailyPercent' | 'assistantOutputDailyPercent'
  label: string
  monthlyKey: 'assistantInputTokensPerMonth' | 'assistantOutputTokensPerMonth'
}[] = [
  {
    key: 'assistantInputDailyPercent',
    label: 'Assistant input daily % of monthly',
    monthlyKey: 'assistantInputTokensPerMonth',
  },
  {
    key: 'assistantOutputDailyPercent',
    label: 'Assistant output daily % of monthly',
    monthlyKey: 'assistantOutputTokensPerMonth',
  },
]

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
  if (!response.ok) throw new Error(body.error || 'Unable to save this package.')
  return body as T
}

function blankForm(sortOrder: number): PackageForm {
  return {
    id: '',
    name: '',
    price: '',
    sortOrder: String(sortOrder),
    popular: false,
    hidden: false,
    promoCode: '',
    features: '',
    aiScansPerMonth: '0',
    activeSignals: '0',
    signalCreationsPerMonth: '0',
    assistantInputTokensPerMonth: '0',
    assistantOutputTokensPerMonth: '0',
    assistantInputDailyPercent: '15',
    assistantOutputDailyPercent: '15',
    semanticSearchesPerMonth: '0',
  }
}

function formFromPackage(pkg: AdminPackage): PackageForm {
  return {
    id: pkg.id,
    name: pkg.name,
    price: (pkg.priceCents / 100).toFixed(2),
    sortOrder: String(pkg.sortOrder),
    popular: pkg.popular,
    hidden: pkg.hidden === true,
    promoCode: pkg.promoCode || '',
    features: pkg.features.join('\n'),
    aiScansPerMonth: String(pkg.limits.aiScansPerMonth),
    activeSignals: String(pkg.limits.activeSignals),
    signalCreationsPerMonth: String(pkg.limits.signalCreationsPerMonth),
    assistantInputTokensPerMonth: String(pkg.limits.assistantInputTokensPerMonth),
    assistantOutputTokensPerMonth: String(pkg.limits.assistantOutputTokensPerMonth),
    assistantInputDailyPercent: String(pkg.limits.assistantInputDailyPercent ?? 15),
    assistantOutputDailyPercent: String(pkg.limits.assistantOutputDailyPercent ?? 15),
    semanticSearchesPerMonth: String(pkg.limits.semanticSearchesPerMonth),
  }
}

function dailyFromPercent(monthly: string, percent: string): string | null {
  const month = whole(monthly)
  const pct = whole(percent)
  if (month == null || pct == null || pct > 100) return null
  return Math.floor((month * pct) / 100).toLocaleString()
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

export function PackagesManager() {
  const [packages, setPackages] = useState<AdminPackage[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [editor, setEditor] = useState<{ mode: 'add' | 'edit'; form: PackageForm } | null>(null)
  const [removeTarget, setRemoveTarget] = useState<AdminPackage | null>(null)
  const [pending, setPending] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const load = async () => {
    setIsLoading(true)
    setError(null)
    try {
      const data = await adminRequest<{ packages: AdminPackage[] }>('/api/admin/packages')
      setPackages(data.packages)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Failed to load packages.')
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const save = async () => {
    if (!editor || pending) return
    const { mode, form } = editor
    const isFree = mode === 'edit' && form.id === 'free'
    const priceCents = isFree ? 0 : dollarsToCents(form.price)
    const sortOrder = whole(form.sortOrder)
    const limits = {} as PackageLimits
    for (const field of LIMIT_FIELDS) {
      const value = whole(form[field.key])
      if (value == null) {
        setFormError(`${field.label} must be a whole number.`)
        return
      }
      limits[field.key] = value
    }
    for (const field of PERCENT_FIELDS) {
      const value = whole(form[field.key])
      if (value == null || value > 100) {
        setFormError(`${field.label} must be a whole number from 0 to 100.`)
        return
      }
      limits[field.key] = value
    }
    if (!form.name.trim()) {
      setFormError('Enter a package name.')
      return
    }
    if (priceCents == null) {
      setFormError('Enter a monthly price like 12.99.')
      return
    }
    if (sortOrder == null) {
      setFormError('Order must be a whole number.')
      return
    }
    const id = form.id.trim().toLowerCase()
    if (mode === 'add' && !/^[a-z][a-z0-9_]{1,31}$/.test(id)) {
      setFormError('Use a short id: lowercase letters, numbers, and underscores.')
      return
    }

    setPending(true)
    setFormError(null)
    const payload = {
      id,
      name: form.name.trim(),
      priceCents,
      sortOrder,
      popular: form.popular,
      hidden: isFree ? false : form.hidden,
      promoCode: isFree ? '' : form.promoCode.trim(),
      features: form.features.split('\n').map((line) => line.trim()).filter(Boolean),
      limits,
    }
    try {
      if (mode === 'add') {
        await adminRequest('/api/admin/packages', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        setNotice(`${payload.name} was added.`)
      } else {
        await adminRequest(`/api/admin/packages/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        setNotice(`${payload.name} was updated.`)
      }
      setEditor(null)
      await load()
    } catch (saveError) {
      setFormError(saveError instanceof Error ? saveError.message : 'This package could not be saved.')
    } finally {
      setPending(false)
    }
  }

  const remove = async () => {
    if (!removeTarget || pending) return
    setPending(true)
    setFormError(null)
    try {
      await adminRequest(`/api/admin/packages/${encodeURIComponent(removeTarget.id)}`, { method: 'DELETE' })
      setNotice(`${removeTarget.name} was removed.`)
      setRemoveTarget(null)
      await load()
    } catch (removeError) {
      setFormError(removeError instanceof Error ? removeError.message : 'This package could not be removed.')
    } finally {
      setPending(false)
    }
  }

  const nextSort = packages.reduce((max, pkg) => Math.max(max, pkg.sortOrder), -1) + 1

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Packages</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Add, change, or remove plans. Hidden packages stay out of customer checkout, and administrators can still assign them. Paid packages are billed monthly through Stripe.
          </p>
        </div>
        <Button
          onClick={() => {
            setFormError(null)
            setEditor({ mode: 'add', form: blankForm(nextSort) })
          }}
        >
          Add package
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
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Package</TableHead>
                    <TableHead>Price</TableHead>
                    <TableHead>Promo</TableHead>
                    <TableHead>Limits</TableHead>
                    <TableHead>Checkout</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {packages.map((pkg) => (
                    <TableRow key={pkg.id}>
                      <TableCell className="align-top whitespace-nowrap">
                        <div className="font-medium">{pkg.name}</div>
                        <div className="text-xs text-muted-foreground">{pkg.id}{pkg.popular ? ' · Popular' : ''}{pkg.hidden ? ' · Hidden' : ''}</div>
                      </TableCell>
                      <TableCell className="align-top whitespace-nowrap">
                        {pkg.priceCents === 0 ? 'Free' : `${formatPrice(pkg.priceCents)} / month`}
                      </TableCell>
                      <TableCell className="align-top whitespace-nowrap text-sm text-muted-foreground">
                        {pkg.promoCode || '—'}
                      </TableCell>
                      <TableCell className="align-top text-sm text-muted-foreground">
                        <div className="grid gap-0.5 whitespace-nowrap">
                          <span>{pkg.limits.aiScansPerMonth.toLocaleString()} scans · {pkg.limits.activeSignals} signals</span>
                          <span>{pkg.limits.signalCreationsPerMonth.toLocaleString()} creations · {pkg.limits.semanticSearchesPerMonth.toLocaleString()} deep searches</span>
                          <span>{pkg.limits.assistantInputTokensPerMonth.toLocaleString()} in · {pkg.limits.assistantOutputTokensPerMonth.toLocaleString()} out tokens</span>
                          <span>
                            Daily {pkg.limits.assistantInputDailyPercent ?? 15}% in · {pkg.limits.assistantOutputDailyPercent ?? 15}% out
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="align-top whitespace-nowrap text-sm text-muted-foreground">
                        {pkg.id === 'free' ? 'Included' : pkg.stripePriceId ? 'Linked' : 'Not linked'}
                      </TableCell>
                      <TableCell className="align-top text-right">
                        <div className="flex justify-end gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setFormError(null)
                              setEditor({ mode: 'edit', form: formFromPackage(pkg) })
                            }}
                          >
                            Edit
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={pkg.id === 'free'}
                            onClick={() => {
                              setFormError(null)
                              setRemoveTarget(pkg)
                            }}
                          >
                            Remove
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

      <Dialog open={!!editor} onOpenChange={(open) => { if (!open && !pending) setEditor(null) }}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editor?.mode === 'add' ? 'Add package' : 'Change package'}</DialogTitle>
            <DialogDescription>
              Customers see this name, price, and feature list when the package is visible. Saving a paid package updates its Stripe price.
            </DialogDescription>
          </DialogHeader>
          {editor && (
            <div className="grid gap-4">
              {editor.mode === 'add' ? (
                <div className="grid gap-2">
                  <Label htmlFor="package-id">Id</Label>
                  <Input
                    id="package-id"
                    value={editor.form.id}
                    onChange={(event) => setEditor({ ...editor, form: { ...editor.form, id: event.target.value } })}
                    placeholder="starter"
                    autoCapitalize="none"
                  />
                  <p className="text-xs text-muted-foreground">Lowercase letters, numbers, and underscores. This cannot be changed later.</p>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Id: {editor.form.id}</p>
              )}
              <div className="grid gap-2">
                <Label htmlFor="package-name">Name</Label>
                <Input
                  id="package-name"
                  value={editor.form.name}
                  onChange={(event) => setEditor({ ...editor, form: { ...editor.form, name: event.target.value } })}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="package-price">Monthly price (USD)</Label>
                  <Input
                    id="package-price"
                    inputMode="decimal"
                    disabled={editor.form.id === 'free'}
                    value={editor.form.id === 'free' ? '0.00' : editor.form.price}
                    onChange={(event) => setEditor({ ...editor, form: { ...editor.form, price: event.target.value } })}
                    placeholder="12.99"
                  />
                </div>
                <div className="grid gap-2">
                  <div className="flex items-center gap-1">
                    <Label htmlFor="package-order">Order</Label>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          className="inline-flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          aria-label="About order"
                        >
                          <CircleHelp className="size-3.5" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="top" className="z-[80] max-w-xs text-left leading-relaxed">
                        Lower numbers appear first. Free always stays first.
                      </TooltipContent>
                    </Tooltip>
                  </div>
                  <Input
                    id="package-order"
                    inputMode="numeric"
                    disabled={editor.form.id === 'free'}
                    value={editor.form.sortOrder}
                    onChange={(event) => setEditor({ ...editor, form: { ...editor.form, sortOrder: event.target.value } })}
                  />
                </div>
              </div>
              {editor.form.id !== 'free' && (
                <div className="grid gap-2">
                  <div className="flex items-center gap-1">
                    <Label htmlFor="package-promo">Promo code</Label>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          className="inline-flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          aria-label="About promo code"
                        >
                          <CircleHelp className="size-3.5" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="top" className="z-[80] max-w-xs text-left leading-relaxed">
                        Optional. Must match an active Stripe promo code. Auto-applied at checkout and used to show the discounted price to customers. Leave empty for full price.
                      </TooltipContent>
                    </Tooltip>
                  </div>
                  <Input
                    id="package-promo"
                    value={editor.form.promoCode}
                    onChange={(event) => setEditor({ ...editor, form: { ...editor.form, promoCode: event.target.value } })}
                    placeholder="e.g. PUBLICBETA"
                    autoCapitalize="characters"
                  />
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                {LIMIT_FIELDS.map((field) => (
                  <div key={field.key} className="grid gap-2">
                    <Label htmlFor={`package-${field.key}`}>{field.label}</Label>
                    <Input
                      id={`package-${field.key}`}
                      inputMode="numeric"
                      value={editor.form[field.key]}
                      onChange={(event) => setEditor({
                        ...editor,
                        form: { ...editor.form, [field.key]: event.target.value },
                      })}
                    />
                  </div>
                ))}
                {PERCENT_FIELDS.map((field) => {
                  const daily = dailyFromPercent(editor.form[field.monthlyKey], editor.form[field.key])
                  return (
                    <div key={field.key} className="grid gap-2">
                      <Label htmlFor={`package-${field.key}`}>{field.label}</Label>
                      <Input
                        id={`package-${field.key}`}
                        inputMode="numeric"
                        value={editor.form[field.key]}
                        onChange={(event) => setEditor({
                          ...editor,
                          form: { ...editor.form, [field.key]: event.target.value },
                        })}
                      />
                      <p className="text-xs text-muted-foreground">
                        {daily == null
                          ? 'Enter 0–100. Daily tokens = percentage × monthly limit.'
                          : `Daily cap: ${daily} tokens (${editor.form[field.key]}% of monthly).`}
                      </p>
                    </div>
                  )
                })}
              </div>
              <div className="grid gap-2">
                <Label htmlFor="package-features">Features</Label>
                <Textarea
                  id="package-features"
                  rows={5}
                  value={editor.form.features}
                  onChange={(event) => setEditor({ ...editor, form: { ...editor.form, features: event.target.value } })}
                  placeholder={'One feature per line'}
                />
              </div>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={editor.form.popular}
                  onCheckedChange={(checked) => setEditor({ ...editor, form: { ...editor.form, popular: checked === true } })}
                />
                Show as the popular package
              </label>
              <label className="flex items-start gap-2 text-sm">
                <Checkbox
                  className="mt-0.5"
                  checked={editor.form.id === 'free' ? false : editor.form.hidden}
                  disabled={editor.form.id === 'free'}
                  onCheckedChange={(checked) => setEditor({ ...editor, form: { ...editor.form, hidden: checked === true } })}
                />
                <span>
                  <span className="block">Hide from customers</span>
                  <span className="block text-muted-foreground">
                    Hidden packages stay out of checkout and upgrades. Assign them from a user&apos;s subscription tab.
                  </span>
                </span>
              </label>
              {formError && (
                <Alert variant="destructive">
                  <AlertDescription>{formError}</AlertDescription>
                </Alert>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={pending} onClick={() => setEditor(null)}>Cancel</Button>
            <Button disabled={pending} onClick={() => void save()}>{pending ? 'Saving…' : 'Save package'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!removeTarget} onOpenChange={(open) => { if (!open && !pending) { setRemoveTarget(null); setFormError(null) } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {removeTarget?.name}?</DialogTitle>
            <DialogDescription>
              Customers will no longer see this package. Removal is blocked while anyone is still subscribed or scheduled to move onto it.
            </DialogDescription>
          </DialogHeader>
          {formError && (
            <Alert variant="destructive">
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={pending} onClick={() => setRemoveTarget(null)}>Cancel</Button>
            <Button variant="destructive" disabled={pending} onClick={() => void remove()}>
              {pending ? 'Removing…' : 'Remove package'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
