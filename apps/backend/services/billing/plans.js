const PLAN_ORDER = ['free', 'plus', 'pro', 'max']

const DEFAULT_PLANS = {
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
    stripePriceId: null,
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
    stripePriceId: null,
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
    stripePriceId: null,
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
    stripePriceId: null,
  },
}

const USAGE_LABELS = {
  ai_scan: { plural: 'AI expense scans', short: 'AI expense scans' },
  assistant_input_token: { plural: 'AI Assistant input tokens', short: 'AI Assistant input tokens' },
  assistant_output_token: { plural: 'AI Assistant output tokens', short: 'AI Assistant output tokens' },
  assistant_input_token_daily: { plural: 'AI Assistant input allowance', short: 'AI Assistant input (daily)' },
  assistant_output_token_daily: { plural: 'AI Assistant output allowance', short: 'AI Assistant output (daily)' },
  active_signal: { plural: 'active Signals', short: 'Active Signals' },
  signal_creation: { plural: 'Signal creations', short: 'Signal creations' },
  semantic_search: { plural: 'AI deep searches', short: 'AI deep searches' },
}

const TIER_LABELS = {
  free: 'Limited',
  plus: 'More',
  pro: 'Expanded',
  max: 'Maximum',
}

function isPlanId(value) {
  return value === 'free' || value === 'plus' || value === 'pro' || value === 'max'
}

function isPackageId(value) {
  return typeof value === 'string' && /^[a-z][a-z0-9_]{1,31}$/.test(value)
}

function sortPlans(plans) {
  return [...plans].sort((a, b) => {
    if (a.id === 'free') return -1
    if (b.id === 'free') return 1
    const order = (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
    return order || String(a.id).localeCompare(String(b.id))
  })
}

function nextPlanId(id, order = PLAN_ORDER) {
  const index = order.indexOf(id)
  return index >= 0 && index < order.length - 1 ? order[index + 1] : null
}

function comparePlans(a, b, order = PLAN_ORDER) {
  const rank = (id) => {
    const index = order.indexOf(id)
    return index < 0 ? -1 : index
  }
  return rank(a) - rank(b)
}

function dailyTokenLimit(monthlyLimit, percent) {
  const monthly = Math.max(0, Math.trunc(Number(monthlyLimit) || 0))
  const pct = Math.min(100, Math.max(0, Math.trunc(Number(percent) || 0)))
  return Math.floor((monthly * pct) / 100)
}

function limitFor(limits, kind) {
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
    default:
      return 0
  }
}

function isDailyKind(kind) {
  return kind === 'assistant_input_token_daily' || kind === 'assistant_output_token_daily'
}

function isTokenKind(kind) {
  return (
    kind === 'assistant_input_token' ||
    kind === 'assistant_output_token' ||
    kind === 'assistant_input_token_daily' ||
    kind === 'assistant_output_token_daily'
  )
}

function isQualitativeKind(kind) {
  return kind === 'semantic_search' || isTokenKind(kind)
}

function formatPrice(cents) {
  if (cents === 0) return '$0'
  return `$${(cents / 100).toFixed(2)}`
}

function buildLimitMessage(kind, limit, planName) {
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
  return `You've used all ${limit} ${noun} included in your ${planName} plan this month.`
}

/**
 * SMS-sized quota reply: which allowance was hit + upgrade nudge naming the next package.
 * @param {{ kind?: string, planId?: string, planName?: string, nextPlanId?: string|null }} payload
 */
function buildSmsAssistantLimitMessage(payload) {
  const planName =
    payload?.planName ||
    DEFAULT_PLANS[payload?.planId]?.name ||
    'current'
  const nextName =
    (payload?.nextPlanId && DEFAULT_PLANS[payload.nextPlanId]?.name) ||
    (payload?.nextPlanId
      ? String(payload.nextPlanId).charAt(0).toUpperCase() + String(payload.nextPlanId).slice(1)
      : null)

  if (isDailyKind(payload?.kind)) {
    return nextName
      ? `You've reached today's daily AI Assistant quota on your ${planName} plan. It resets tomorrow. Upgrade to ${nextName} in the app for a higher daily allowance.`
      : `You've reached today's daily AI Assistant quota on your ${planName} plan. It resets tomorrow.`
  }

  return nextName
    ? `You've reached this month's AI Assistant quota on your ${planName} plan. Upgrade to ${nextName} in the app to continue, or wait until it resets.`
    : `You've reached this month's AI Assistant quota on your ${planName} plan. Please wait until it resets.`
}

function publicPlan(plan) {
  if (!plan) return plan
  const {
    stripePriceId: _stripePriceId,
    stripeProductId: _stripeProductId,
    stripePromoCodeId: _stripePromoCodeId,
    promoCode: _promoCode,
    createdAt: _createdAt,
    updatedAt: _updatedAt,
    ...rest
  } = plan
  return rest
}

module.exports = {
  PLAN_ORDER,
  DEFAULT_PLANS,
  USAGE_LABELS,
  TIER_LABELS,
  isPlanId,
  isPackageId,
  sortPlans,
  nextPlanId,
  comparePlans,
  dailyTokenLimit,
  limitFor,
  isDailyKind,
  isTokenKind,
  isQualitativeKind,
  formatPrice,
  buildLimitMessage,
  buildSmsAssistantLimitMessage,
  publicPlan,
}
