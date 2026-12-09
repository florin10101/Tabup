import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Check } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { CheckoutDialog } from '@/components/billing/checkout-dialog'
import { ChangePlanDialog } from '@/components/billing/change-plan-dialog'
import { DiscountChip, PlanPrice } from '@/components/billing/plan-price'
import { requestManualEntry, subscribeLimitReached } from '@/lib/billing/limit-events'
import {
  DEFAULT_PLANS,
  formatUsageCount,
  isDailyKind,
  isKnownPlanId,
  isQualitativeKind,
  isTokenKind,
  limitFor,
  monthlyKindFor,
  tierLabel,
  USAGE_LABELS,
  type LimitReachedPayload,
  type UsageKind,
} from '@/lib/billing/plans'
import { finalizeCheckoutRequest, useBillingSummary, usePlans, type PublicPlan } from '@/lib/billing/use-billing'

const LIMIT_TITLE: Record<UsageKind, string> = {
  ai_scan: 'AI expense scan limit reached',
  active_signal: 'Active Signal limit reached',
  signal_creation: 'Signal creation limit reached',
  assistant_input_token: 'Monthly AI Assistant quota reached',
  assistant_output_token: 'Monthly AI Assistant quota reached',
  assistant_input_token_daily: 'Daily AI Assistant quota reached',
  assistant_output_token_daily: 'Daily AI Assistant quota reached',
  semantic_search: 'AI deep search limit reached',
}

const ROW_LABEL: Record<UsageKind, string> = {
  ai_scan: 'AI expense scans',
  active_signal: 'Active Signals',
  signal_creation: 'Signal creations',
  assistant_input_token: 'Monthly AI Assistant quota',
  assistant_output_token: 'Monthly AI Assistant quota',
  assistant_input_token_daily: 'Daily AI Assistant quota',
  assistant_output_token_daily: 'Daily AI Assistant quota',
  semantic_search: 'AI deep searches',
}

function nextResetLabel(): string {
  const now = new Date()
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))
  return reset.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
}

function formatMultiplier(from: number, to: number): string | null {
  if (from <= 0 || to <= from) return null
  const ratio = Math.round((to / from) * 10) / 10
  return `${Number.isInteger(ratio) ? ratio : ratio.toFixed(1)}x`
}

function UsageMeter({ kind, used, limit }: { kind: UsageKind; used: number; limit: number }) {
  const label = ROW_LABEL[kind]
  if (isQualitativeKind(kind)) {
    return (
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-foreground">{label}</span>
        <span className="font-medium text-destructive">Limit reached</span>
      </div>
    )
  }
  const percent = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 100
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-foreground">{label}</span>
        <span className="font-medium tabular-nums text-destructive">
          {formatUsageCount(used)} of {formatUsageCount(limit)}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={Math.min(used, limit)}
        className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted"
      >
        <div className="h-full rounded-full bg-destructive" style={{ width: `${percent}%` }} />
      </div>
    </div>
  )
}

function PlanUpgradeCard({
  plan,
  current,
  hitKind,
}: {
  plan: PublicPlan
  current: PublicPlan
  hitKind: UsageKind
}) {
  const compareKind = monthlyKindFor(hitKind)
  const qualitative = isQualitativeKind(compareKind) || isTokenKind(hitKind)
  const rowLabel = isTokenKind(hitKind)
    ? isDailyKind(hitKind)
      ? 'Daily AI Assistant quota'
      : 'Monthly AI Assistant quota'
    : ROW_LABEL[hitKind]
  const from = qualitative ? tierLabel(current.id) : formatUsageCount(limitFor(current.limits, compareKind))
  const to = qualitative ? tierLabel(plan.id) : formatUsageCount(limitFor(plan.limits, compareKind))
  const multiplier = qualitative
    ? null
    : formatMultiplier(limitFor(current.limits, compareKind), limitFor(plan.limits, compareKind))

  return (
    <section aria-label={`${plan.name} plan`} className="grid gap-4 rounded-2xl border bg-card p-4">
      <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-base font-semibold text-foreground">{plan.name}</h3>
          <DiscountChip plan={plan} />
        </div>
        <PlanPrice plan={plan} />
      </header>

      <div className="flex items-center justify-between gap-3 rounded-md bg-success/10 px-3 py-2 text-sm">
        <span className="font-medium text-foreground">{rowLabel}</span>
        <span className="flex items-center gap-2 tabular-nums">
          <span className="text-muted-foreground">{from}</span>
          <ArrowRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="sr-only">to</span>
          <span className="font-semibold text-foreground">{to}</span>
          {multiplier && <span className="text-xs font-medium text-success">{multiplier}</span>}
        </span>
      </div>

      <ul className="grid gap-2">
        {plan.features.map((feature) => (
          <li key={feature} className="flex items-start gap-2 text-sm text-foreground">
            <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
            <span className="text-pretty">{feature}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function UpgradePrompt() {
  const navigate = useNavigate()
  const { plans } = usePlans()
  const { summary } = useBillingSummary()
  const [open, setOpen] = useState(false)
  const [payload, setPayload] = useState<LimitReachedPayload | null>(null)
  const [checkoutPlan, setCheckoutPlan] = useState<PublicPlan | null>(null)
  const [changeTarget, setChangeTarget] = useState<PublicPlan | null>(null)
  const [selectedPlanId, setSelectedPlanId] = useState<PublicPlan['id'] | null>(null)

  useEffect(
    () =>
      subscribeLimitReached((next) => {
        setPayload(next)
        setSelectedPlanId(null)
        setOpen(true)
      }),
    [],
  )

  const findPlan = (id: string): PublicPlan | null =>
    plans.find((plan) => plan.id === id) ?? (isKnownPlanId(id) ? DEFAULT_PLANS[id] : null)

  const current = payload ? findPlan(payload.planId) : null
  const currentIndex = payload ? plans.findIndex((plan) => plan.id === payload.planId) : -1
  const upgradeOptions = payload
    ? (currentIndex >= 0 ? plans.slice(currentIndex + 1) : plans.filter((plan) => plan.priceCents > 0))
    : []
  const next =
    upgradeOptions.find((plan) => plan.id === selectedPlanId) ??
    upgradeOptions.find((plan) => plan.popular) ??
    upgradeOptions[0] ??
    null

  const title = payload ? LIMIT_TITLE[payload.kind] : 'Limit reached'

  const description = (() => {
    if (!payload || !current) return payload?.message
    const plural = USAGE_LABELS[payload.kind].plural
    if (payload.kind === 'active_signal') {
      return `${current.name} includes ${payload.limit} ${plural} at a time, and all ${payload.limit} are running. Complete or delete one to free up a slot.`
    }
    if (isTokenKind(payload.kind)) {
      if (isDailyKind(payload.kind)) {
        return `You've reached today's daily AI Assistant quota on ${current.name}. It resets tomorrow, or upgrade for a higher daily allowance.`
      }
      const renewal =
        payload.planId === 'free'
          ? `Your monthly quota resets on ${nextResetLabel()}.`
          : 'Your monthly quota renews with your next billing period.'
      return `You've reached this month's AI Assistant quota on ${current.name}. Upgrade to continue, or wait until it resets. ${renewal}`
    }
    const renewal = payload.planId === 'free' ? `Your allowance resets on ${nextResetLabel()}.` : 'Your allowance renews with your next billing period.'
    if (isQualitativeKind(payload.kind)) {
      return `You've reached the ${plural} included in ${current.name} this month. ${renewal}`
    }
    return `You've used ${payload.used} of the ${payload.limit} ${plural} included in ${current.name} this month. ${renewal}`
  })()

  const startUpgrade = (plan: PublicPlan) => {
    setOpen(false)
    if (payload?.planId && payload.planId !== 'free' && summary && summary.planId !== 'free') {
      setChangeTarget(plan)
      return
    }
    setCheckoutPlan(plan)
  }

  const enterManually = () => {
    setOpen(false)
    if (!requestManualEntry()) navigate('/')
  }

  return (
    <>
      <ResponsiveDialog open={open} onOpenChange={setOpen}>
        <ResponsiveDialogContent height="tall">
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>{title}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>{description}</ResponsiveDialogDescription>
          </ResponsiveDialogHeader>

          {payload && current && (
            <ResponsiveDialogBody>
              <UsageMeter kind={payload.kind} used={payload.used} limit={payload.limit} />
              {upgradeOptions.length > 1 && next && (
                <Tabs value={next.id} onValueChange={(value) => setSelectedPlanId(value as PublicPlan['id'])}>
                  <TabsList
                    aria-label="Compare plans"
                    className="h-auto min-h-0 w-full gap-0.5 rounded-full p-1 sm:min-h-0"
                  >
                    {upgradeOptions.map((plan) => (
                      <TabsTrigger
                        key={plan.id}
                        value={plan.id}
                        className="h-auto min-h-0 flex-1 rounded-full border-0 px-3 py-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground data-[state=active]:text-foreground sm:min-h-0 dark:text-muted-foreground"
                      >
                        {plan.name}
                      </TabsTrigger>
                    ))}
                  </TabsList>
                </Tabs>
              )}
              {next && <PlanUpgradeCard plan={next} current={current} hitKind={payload.kind} />}
            </ResponsiveDialogBody>
          )}

          <ResponsiveDialogFooter stacked>
            {payload?.kind === 'ai_scan' ? (
              <Button type="button" variant="outline" onClick={enterManually}>
                Enter manually
              </Button>
            ) : (
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Close
              </Button>
            )}
            {next && (
              <Button
                type="button"
                className="bg-success-solid text-success-foreground hover:bg-success-solid-hover"
                onClick={() => startUpgrade(next)}
              >
                Upgrade to {next.name}
              </Button>
            )}
          </ResponsiveDialogFooter>
        </ResponsiveDialogContent>
      </ResponsiveDialog>

      {summary && (
        <ChangePlanDialog
          target={changeTarget}
          summary={summary}
          onOpenChange={(isOpen) => !isOpen && setChangeTarget(null)}
        />
      )}

      <CheckoutDialog
        plan={checkoutPlan}
        onOpenChange={(isOpen) => !isOpen && setCheckoutPlan(null)}
        onComplete={async (plan) => {
          setCheckoutPlan(null)
          try {
            await finalizeCheckoutRequest()
            toast.success(`You're now on ${plan.name}. Go ahead and pick up where you left off.`)
          } catch {
            toast.success('Payment received. Your plan will update in a moment.')
          }
        }}
      />
    </>
  )
}
