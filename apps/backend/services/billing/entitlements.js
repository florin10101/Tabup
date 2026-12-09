const { getPlanMap, toPublicPlan } = require('./catalog')
const {
  addUsageRow,
  consumeUsageRow,
  countActiveSignals,
  getSubscription,
  readUsageCounts,
  readUsageRow,
  releaseUsageRow,
} = require('./store')
const {
  buildLimitMessage,
  isPackageId,
  limitFor,
  nextPlanId,
  sortPlans,
} = require('./plans')

const ASSISTANT_DAILY_KIND = {
  assistant_input_token: 'assistant_input_token_daily',
  assistant_output_token: 'assistant_output_token_daily',
}

const PAID_ACCESS_STATUSES = new Set(['active', 'trialing', 'past_due'])

class LimitReachedError extends Error {
  constructor(payload) {
    super(payload.message)
    this.name = 'LimitReachedError'
    this.payload = payload
  }
}

function calendarMonthPeriod(now = new Date()) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))
  return { start: start.toISOString(), end: end.toISOString() }
}

function calendarDayPeriod(now = new Date()) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1))
  return { start: start.toISOString(), end: end.toISOString() }
}

function adminGrantExpired(subscription, now = new Date()) {
  if (subscription?.managed_by !== 'admin' || !subscription.cancel_at_period_end || !subscription.current_period_end) {
    return false
  }
  const end = new Date(subscription.current_period_end).getTime()
  return Number.isFinite(end) && end <= now.getTime()
}

async function getEntitlements(userId) {
  const [subscription, plans] = await Promise.all([getSubscription(userId), getPlanMap()])

  const grantExpired = adminGrantExpired(subscription)
  const paid =
    subscription &&
    !grantExpired &&
    isPackageId(subscription.plan_id) &&
    subscription.plan_id !== 'free' &&
    plans[subscription.plan_id] &&
    PAID_ACCESS_STATUSES.has(subscription.status)

  const planId = paid ? subscription.plan_id : 'free'
  const plan = plans[planId] || plans.free
  const planOrder = sortPlans(Object.values(plans)).map((item) => item.id)
  const base = { planId, plan, subscription, planOrder }

  if (paid && subscription.current_period_start && subscription.current_period_end) {
    return {
      ...base,
      periodStart: new Date(subscription.current_period_start).toISOString(),
      periodEnd: new Date(subscription.current_period_end).toISOString(),
    }
  }

  const period = calendarMonthPeriod()
  return { ...base, periodStart: period.start, periodEnd: period.end }
}

function limitPayload(entitlements, kind, used) {
  const limit = limitFor(entitlements.plan.limits, kind)
  return {
    error: 'limit_reached',
    kind,
    used,
    limit,
    planId: entitlements.planId,
    planName: entitlements.plan.name,
    nextPlanId: nextPlanId(entitlements.planId, entitlements.planOrder),
    message: buildLimitMessage(kind, limit, entitlements.plan.name),
  }
}

async function consumeUsage(userId, kind, amount = 1) {
  let entitlements
  try {
    entitlements = await getEntitlements(userId)
  } catch (error) {
    console.error('[billing] entitlements lookup failed, allowing request:', error)
    return { allowed: true, release: async () => {} }
  }

  const limit = limitFor(entitlements.plan.limits, kind)
  const result = await consumeUsageRow(userId, kind, entitlements.periodStart, limit, amount)
  if (!result) return { allowed: true, release: async () => {} }
  if (!result.allowed) return { allowed: false, payload: limitPayload(entitlements, kind, result.used) }

  return {
    allowed: true,
    release: () => releaseUsageRow(userId, kind, entitlements.periodStart, amount),
  }
}

async function checkUsageCapacity(userId, kind) {
  let entitlements
  try {
    entitlements = await getEntitlements(userId)
  } catch (error) {
    console.error('[billing] entitlements lookup failed, allowing request:', error)
    return { allowed: true }
  }

  const limit = limitFor(entitlements.plan.limits, kind)
  const used = await readUsageRow(userId, kind, entitlements.periodStart)
  if (used == null) return { allowed: true }
  if (used >= limit) return { allowed: false, payload: limitPayload(entitlements, kind, used) }
  return { allowed: true, entitlements, used, limit }
}

async function checkAssistantDailyCapacity(userId, entitlements, monthlyKind) {
  const dailyKind = ASSISTANT_DAILY_KIND[monthlyKind]
  const day = calendarDayPeriod()
  const limit = limitFor(entitlements.plan.limits, dailyKind)
  const used = await readUsageRow(userId, monthlyKind, day.start)
  if (used == null) return { allowed: true }
  if (used >= limit) {
    return {
      allowed: false,
      payload: {
        error: 'limit_reached',
        kind: dailyKind,
        used,
        limit,
        planId: entitlements.planId,
        planName: entitlements.plan.name,
        nextPlanId: nextPlanId(entitlements.planId, entitlements.planOrder),
        message: buildLimitMessage(dailyKind, limit, entitlements.plan.name),
      },
    }
  }
  return { allowed: true }
}

async function checkAssistantTokenCapacity(userId) {
  const input = await checkUsageCapacity(userId, 'assistant_input_token')
  if (!input.allowed) return input
  const output = await checkUsageCapacity(userId, 'assistant_output_token')
  if (!output.allowed) return output

  const entitlements = input.entitlements || output.entitlements
  if (!entitlements) return { allowed: true }

  const dailyInput = await checkAssistantDailyCapacity(userId, entitlements, 'assistant_input_token')
  if (!dailyInput.allowed) return dailyInput
  const dailyOutput = await checkAssistantDailyCapacity(userId, entitlements, 'assistant_output_token')
  if (!dailyOutput.allowed) return dailyOutput

  return { allowed: true, entitlements }
}

async function recordAssistantTokenUsage(userId, usage) {
  const inputTokens = Math.max(0, Math.trunc(Number(usage?.inputTokens) || 0))
  const outputTokens = Math.max(0, Math.trunc(Number(usage?.outputTokens) || 0))
  if (inputTokens <= 0 && outputTokens <= 0) return

  let entitlements
  try {
    entitlements = await getEntitlements(userId)
  } catch (error) {
    console.error('[billing] entitlements lookup failed, skipping token record:', error)
    return
  }

  const day = calendarDayPeriod()
  await Promise.all([
    inputTokens > 0
      ? addUsageRow(userId, 'assistant_input_token', entitlements.periodStart, inputTokens)
      : null,
    outputTokens > 0
      ? addUsageRow(userId, 'assistant_output_token', entitlements.periodStart, outputTokens)
      : null,
    inputTokens > 0
      ? addUsageRow(userId, 'assistant_input_token', day.start, inputTokens)
      : null,
    outputTokens > 0
      ? addUsageRow(userId, 'assistant_output_token', day.start, outputTokens)
      : null,
  ])
}

async function checkSignalCapacity(userId) {
  try {
    const [entitlements, active] = await Promise.all([getEntitlements(userId), countActiveSignals(userId)])
    if (active >= entitlements.plan.limits.activeSignals) {
      return { allowed: false, payload: limitPayload(entitlements, 'active_signal', active) }
    }
    return { allowed: true }
  } catch (error) {
    console.error('[billing] signal capacity check failed, allowing request:', error)
    return { allowed: true }
  }
}

async function consumeSignalCreation(userId) {
  return consumeUsage(userId, 'signal_creation')
}

async function checkScanCapacity(userId) {
  try {
    const entitlements = await getEntitlements(userId)
    const counts = await readUsageCounts(userId, entitlements.periodStart)
    if (counts.ai_scan >= entitlements.plan.limits.aiScansPerMonth) {
      return { allowed: false, payload: limitPayload(entitlements, 'ai_scan', counts.ai_scan) }
    }
    return { allowed: true }
  } catch (error) {
    console.error('[billing] scan capacity check failed, allowing request:', error)
    return { allowed: true }
  }
}

function limitToolOutput(payload) {
  const next = payload.nextPlanId ? payload.nextPlanId.charAt(0).toUpperCase() + payload.nextPlanId.slice(1) : null
  return {
    limitReached: payload,
    upgradeHint: `The user hit a plan limit and an upgrade prompt is shown to them automatically. Briefly explain the limit, then offer to help them upgrade${next ? ` to ${next}` : ''} from Settings > Billing. Do not retry this action.`,
  }
}

function pendingChange(subscription, planId) {
  const pendingPlan = subscription?.pending_plan_id
  if (subscription && pendingPlan && subscription.pending_change_at) {
    return {
      planId: isPackageId(pendingPlan) ? pendingPlan : 'free',
      effectiveAt: subscription.pending_change_at,
    }
  }
  if (subscription?.cancel_at_period_end && subscription.current_period_end && planId !== 'free') {
    return { planId: 'free', effectiveAt: subscription.current_period_end }
  }
  return null
}

async function getBillingSummary(userId) {
  const entitlements = await getEntitlements(userId)
  const [counts, activeSignals] = await Promise.all([
    readUsageCounts(userId, entitlements.periodStart),
    countActiveSignals(userId),
  ])

  const limits = entitlements.plan.limits
  const usage = [
    { kind: 'ai_scan', used: counts.ai_scan, limit: limits.aiScansPerMonth },
    { kind: 'active_signal', used: activeSignals, limit: limits.activeSignals },
    { kind: 'signal_creation', used: counts.signal_creation, limit: limits.signalCreationsPerMonth },
    { kind: 'assistant_input_token', used: counts.assistant_input_token, limit: limits.assistantInputTokensPerMonth },
    { kind: 'assistant_output_token', used: counts.assistant_output_token, limit: limits.assistantOutputTokensPerMonth },
    { kind: 'semantic_search', used: counts.semantic_search, limit: limits.semanticSearchesPerMonth },
  ]

  const subscription = entitlements.subscription
  const grantExpired = adminGrantExpired(subscription)
  const adminManaged = !grantExpired && subscription?.managed_by === 'admin'
  return {
    planId: entitlements.planId,
    plan: await toPublicPlan(entitlements.plan),
    status: grantExpired ? 'canceled' : (subscription?.status ?? 'active'),
    renewsAt: entitlements.planId === 'free' ? null : (subscription?.current_period_end ?? null),
    cancelAtPeriodEnd: grantExpired ? false : !!subscription?.cancel_at_period_end,
    pending: grantExpired ? null : pendingChange(subscription, entitlements.planId),
    usage,
    overLimitKinds: usage.filter((meter) => meter.used > meter.limit).map((meter) => meter.kind),
    hasStripeCustomer: !!subscription?.stripe_customer_id,
    hasStripeSubscription: !!subscription?.stripe_subscription_id,
    managedBy: adminManaged ? 'admin' : null,
    assignedBy: adminManaged ? (subscription.assigned_by ?? null) : null,
  }
}

module.exports = {
  LimitReachedError,
  calendarMonthPeriod,
  calendarDayPeriod,
  getEntitlements,
  consumeUsage,
  checkUsageCapacity,
  checkAssistantTokenCapacity,
  recordAssistantTokenUsage,
  checkSignalCapacity,
  consumeSignalCreation,
  checkScanCapacity,
  limitToolOutput,
  pendingChange,
  adminGrantExpired,
  getBillingSummary,
}
