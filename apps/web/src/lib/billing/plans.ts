export type KnownPlanId = 'free' | 'plus' | 'pro' | 'max'
export type PlanId = string

export const PLAN_ORDER: KnownPlanId[] = ['free', 'plus', 'pro', 'max']

export type UsageKind =
  | 'ai_scan'
  | 'assistant_input_token'
  | 'assistant_output_token'
  | 'assistant_input_token_daily'
  | 'assistant_output_token_daily'
  | 'active_signal'
  | 'signal_creation'
  | 'semantic_search'

export interface PlanLimits {
  aiScansPerMonth: number
  activeSignals: number
  signalCreationsPerMonth: number
  assistantInputTokensPerMonth: number
  assistantOutputTokensPerMonth: number
  assistantInputDailyPercent: number
  assistantOutputDailyPercent: number
  semanticSearchesPerMonth: number
}

export interface PlanCoupon {
  /** Customer-facing promo code. */
  code: string | null
  /** Stripe coupon name. */
  name: string | null
  percentOff: number | null
  /** Promo-code or coupon expiry, whichever is sooner. Null when the discount does not expire. */
  expiresAt: string | null
}

export interface Plan {
  id: PlanId
  name: string
  priceCents: number
  /** Present when a package promo applies; show this as the final amount. */
  discountedPriceCents?: number | null
  /** Active package coupon, when the discounted price comes from one. */
  coupon?: PlanCoupon | null
  limits: PlanLimits
  features: string[]
  popular?: boolean
  hidden?: boolean
}

export function hasPlanDiscount(plan: Pick<Plan, 'priceCents' | 'discountedPriceCents'>): boolean {
  return (
    plan.discountedPriceCents != null &&
    Number.isFinite(plan.discountedPriceCents) &&
    plan.discountedPriceCents < plan.priceCents
  )
}

/** Final amount customers pay after any package promo. */
export function effectivePriceCents(plan: Pick<Plan, 'priceCents' | 'discountedPriceCents'>): number {
  return hasPlanDiscount(plan) ? (plan.discountedPriceCents as number) : plan.priceCents
}

export const DEFAULT_PLANS: Record<KnownPlanId, Plan> = {
  free: {
    id: 'free',
    name: 'Free',
    priceCents: 0,
    limits: {
      aiScansPerMonth: 15,
      activeSignals: 2,
      signalCreationsPerMonth: 2,
      assistantInputTokensPerMonth: 45000,
      assistantOutputTokensPerMonth: 15000,
      assistantInputDailyPercent: 15,
      assistantOutputDailyPercent: 15,
      semanticSearchesPerMonth: 50,
    },
    features: [
      '15 AI expense scans per month',
      'Create up to 2 Signals per month',
      'Up to 2 active Signals at a time',
      'Unlimited basic search',
      'Limited AI deep searches',
      'Limited AI Assistant queries',
    ],
  },
  plus: {
    id: 'plus',
    name: 'Plus',
    priceCents: 299,
    limits: {
      aiScansPerMonth: 75,
      activeSignals: 5,
      signalCreationsPerMonth: 10,
      assistantInputTokensPerMonth: 150000,
      assistantOutputTokensPerMonth: 50000,
      assistantInputDailyPercent: 15,
      assistantOutputDailyPercent: 15,
      semanticSearchesPerMonth: 200,
    },
    features: [
      '75 AI expense scans per month',
      'Create up to 10 Signals per month',
      'Up to 5 active Signals at a time',
      'Unlimited basic search',
      'More AI deep searches',
      'More AI Assistant queries',
    ],
    popular: true,
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    priceCents: 1299,
    limits: {
      aiScansPerMonth: 500,
      activeSignals: 60,
      signalCreationsPerMonth: 100,
      assistantInputTokensPerMonth: 750000,
      assistantOutputTokensPerMonth: 250000,
      assistantInputDailyPercent: 15,
      assistantOutputDailyPercent: 15,
      semanticSearchesPerMonth: 1000,
    },
    features: [
      '500 AI expense scans per month',
      'Create up to 100 Signals per month',
      'Up to 60 active Signals at a time',
      'Unlimited basic search',
      'Expanded AI deep searches',
      'Expanded AI Assistant queries',
    ],
  },
  max: {
    id: 'max',
    name: 'Max',
    priceCents: 2999,
    limits: {
      aiScansPerMonth: 2000,
      activeSignals: 200,
      signalCreationsPerMonth: 200,
      assistantInputTokensPerMonth: 3000000,
      assistantOutputTokensPerMonth: 1000000,
      assistantInputDailyPercent: 15,
      assistantOutputDailyPercent: 15,
      semanticSearchesPerMonth: 5000,
    },
    features: [
      '2,000 AI expense scans per month',
      'Create up to 200 Signals per month',
      'Up to 200 active Signals at a time',
      'Unlimited basic search',
      'Maximum AI deep searches',
      'Maximum AI Assistant queries',
    ],
  },
}

export function isKnownPlanId(value: unknown): value is KnownPlanId {
  return value === 'free' || value === 'plus' || value === 'pro' || value === 'max'
}

export function isPlanId(value: unknown): value is KnownPlanId {
  return isKnownPlanId(value)
}

export function nextPlanId(id: string, order: readonly string[] = PLAN_ORDER): string | null {
  const index = order.indexOf(id)
  return index >= 0 && index < order.length - 1 ? order[index + 1] : null
}

export function comparePlans(a: string, b: string, order: readonly string[] = PLAN_ORDER): number {
  const rank = (id: string) => {
    const index = order.indexOf(id)
    return index < 0 ? -1 : index
  }
  return rank(a) - rank(b)
}

/** Plan to offer first: the one marked popular, then the first paid plan. */
export function preferredPlanId(
  plans: readonly Pick<Plan, 'id' | 'popular' | 'priceCents'>[],
): PlanId | null {
  return (
    plans.find((plan) => plan.popular)?.id ??
    plans.find((plan) => plan.priceCents > 0)?.id ??
    plans[0]?.id ??
    null
  )
}

export function dailyTokenLimit(monthlyLimit: number, percent: number): number {
  const monthly = Math.max(0, Math.trunc(Number(monthlyLimit) || 0))
  const pct = Math.min(100, Math.max(0, Math.trunc(Number(percent) || 0)))
  return Math.floor((monthly * pct) / 100)
}

export function limitFor(limits: PlanLimits, kind: UsageKind): number {
  switch (kind) {
    case 'ai_scan':
      return limits.aiScansPerMonth
    case 'assistant_input_token':
      return limits.assistantInputTokensPerMonth
    case 'assistant_output_token':
      return limits.assistantOutputTokensPerMonth
    case 'assistant_input_token_daily':
      return dailyTokenLimit(limits.assistantInputTokensPerMonth, limits.assistantInputDailyPercent ?? 15)
    case 'assistant_output_token_daily':
      return dailyTokenLimit(limits.assistantOutputTokensPerMonth, limits.assistantOutputDailyPercent ?? 15)
    case 'signal_creation':
      return limits.signalCreationsPerMonth
    case 'semantic_search':
      return limits.semanticSearchesPerMonth
    case 'active_signal':
      return limits.activeSignals
  }
}

export const USAGE_LABELS: Record<UsageKind, { plural: string; short: string }> = {
  ai_scan: { plural: 'AI expense scans', short: 'AI expense scans' },
  assistant_input_token: { plural: 'AI Assistant input tokens', short: 'AI Assistant input tokens' },
  assistant_output_token: { plural: 'AI Assistant output tokens', short: 'AI Assistant output tokens' },
  assistant_input_token_daily: { plural: 'AI Assistant input allowance', short: 'AI Assistant input (daily)' },
  assistant_output_token_daily: { plural: 'AI Assistant output allowance', short: 'AI Assistant output (daily)' },
  active_signal: { plural: 'active Signals', short: 'Active Signals' },
  signal_creation: { plural: 'Signal creations', short: 'Signal creations' },
  semantic_search: { plural: 'AI deep searches', short: 'AI deep searches' },
}

export function isDailyKind(kind: UsageKind): boolean {
  return kind === 'assistant_input_token_daily' || kind === 'assistant_output_token_daily'
}

export function isTokenKind(kind: UsageKind): boolean {
  return (
    kind === 'assistant_input_token' ||
    kind === 'assistant_output_token' ||
    kind === 'assistant_input_token_daily' ||
    kind === 'assistant_output_token_daily'
  )
}

export function monthlyKindFor(kind: UsageKind): UsageKind {
  if (kind === 'assistant_input_token_daily') return 'assistant_input_token'
  if (kind === 'assistant_output_token_daily') return 'assistant_output_token'
  return kind
}

export function isQualitativeKind(kind: UsageKind): boolean {
  return kind === 'semantic_search' || isTokenKind(kind)
}

export function formatUsageCount(value: number): string {
  return value.toLocaleString('en-US')
}

export const TIER_LABELS: Record<KnownPlanId, string> = {
  free: 'Limited',
  plus: 'More',
  pro: 'Expanded',
  max: 'Maximum',
}

export function tierLabel(planId: string): string {
  return isKnownPlanId(planId) ? TIER_LABELS[planId] : 'Included'
}

export function formatPrice(cents: number): string {
  if (cents === 0) return '$0'
  return `$${(cents / 100).toFixed(2)}`
}

export interface LimitReachedPayload {
  error: 'limit_reached'
  kind: UsageKind
  used: number
  limit: number
  planId: PlanId
  nextPlanId: PlanId | null
  message: string
}

export function buildLimitMessage(kind: UsageKind, limit: number, planName: string): string {
  if (kind === 'active_signal') {
    return `Your ${planName} plan includes ${limit} active ${limit === 1 ? 'Signal' : 'Signals'}, and you're using all of them.`
  }
  if (isTokenKind(kind)) {
    if (isDailyKind(kind)) {
      return `You've reached today's daily AI Assistant quota on your ${planName} plan. It resets tomorrow, or you can upgrade for a higher daily allowance.`
    }
    return `You've reached this month's AI Assistant quota on your ${planName} plan. Upgrade to continue, or wait until it resets.`
  }
  const noun = USAGE_LABELS[kind].plural
  if (isQualitativeKind(kind)) {
    return `You've reached the ${noun} included in your ${planName} plan this month.`
  }
  return `You've used all ${formatUsageCount(limit)} ${noun} included in your ${planName} plan this month.`
}

export interface PendingChange {
  planId: PlanId | 'free'
  effectiveAt: string
}

export interface UsageMeter {
  kind: UsageKind
  used: number
  limit: number
}

export interface BillingSummary {
  planId: PlanId
  plan: Plan
  status: string
  renewsAt: string | null
  cancelAtPeriodEnd: boolean
  pending: PendingChange | null
  usage: UsageMeter[]
  overLimitKinds: UsageKind[]
  hasStripeCustomer: boolean
  hasStripeSubscription?: boolean
  managedBy?: 'admin' | null
  assignedBy?: string | null
}
