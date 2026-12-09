const { getStripe } = require('../stripe')
const {
  computeDiscountedPriceCents,
  getActivePromoById,
  findActivePromoByCode,
  publicCouponSummary,
} = require('./coupons')
const { ensurePackages } = require('./packages')
const { DEFAULT_PLANS, PLAN_ORDER, isPlanId, publicPlan, sortPlans } = require('./plans')

const CACHE_MS = 300_000
let cache = { at: 0, value: null }

function positiveInt(value, fallback) {
  const parsed = Number.parseInt(value ?? '', 10)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback
}

function percentInt(value, fallback) {
  const parsed = Number.parseInt(value ?? '', 10)
  return Number.isInteger(parsed) && parsed >= 0 && parsed <= 100 ? parsed : fallback
}

function clonePlans(source) {
  const cloned = {}
  for (const id of PLAN_ORDER) {
    cloned[id] = {
      ...source[id],
      limits: { ...source[id].limits },
      features: [...source[id].features],
      sortOrder: PLAN_ORDER.indexOf(id),
      stripeProductId: null,
    }
  }
  return cloned
}

function planFromProduct(product, fallback) {
  const price = product.default_price
  if (!price || typeof price === 'string' || !price.active || price.unit_amount == null) return null
  if (price.recurring?.interval !== 'month') return null

  const meta = product.metadata ?? {}
  const features = meta.features
    ? meta.features.split('|').map((feature) => feature.trim()).filter(Boolean)
    : fallback.features

  return {
    id: fallback.id,
    name: product.name.replace(/^Tab Up\s+/i, '') || fallback.name,
    priceCents: price.unit_amount,
    stripePriceId: price.id,
    popular: fallback.popular,
    features,
    sortOrder: fallback.sortOrder ?? PLAN_ORDER.indexOf(fallback.id),
    limits: {
      aiScansPerMonth: positiveInt(meta.ai_scans_per_month, fallback.limits.aiScansPerMonth),
      activeSignals: positiveInt(meta.active_signals, fallback.limits.activeSignals),
      signalCreationsPerMonth: positiveInt(meta.signal_creations_per_month, fallback.limits.signalCreationsPerMonth),
      semanticSearchesPerMonth: positiveInt(meta.semantic_searches_per_month, fallback.limits.semanticSearchesPerMonth),
      assistantInputTokensPerMonth: positiveInt(
        meta.assistant_input_tokens_per_month,
        meta.assistant_queries_per_month != null && meta.assistant_queries_per_month !== ''
          ? positiveInt(meta.assistant_queries_per_month, 0) * 1500
          : fallback.limits.assistantInputTokensPerMonth,
      ),
      assistantOutputTokensPerMonth: positiveInt(
        meta.assistant_output_tokens_per_month,
        meta.assistant_queries_per_month != null && meta.assistant_queries_per_month !== ''
          ? positiveInt(meta.assistant_queries_per_month, 0) * 500
          : fallback.limits.assistantOutputTokensPerMonth,
      ),
      assistantInputDailyPercent: percentInt(
        meta.assistant_input_daily_percent,
        fallback.limits.assistantInputDailyPercent,
      ),
      assistantOutputDailyPercent: percentInt(
        meta.assistant_output_daily_percent,
        fallback.limits.assistantOutputDailyPercent,
      ),
    },
  }
}

async function loadPlansFromStripe() {
  const plans = clonePlans(DEFAULT_PLANS)
  if (!process.env.STRIPE_SECRET_KEY) return plans

  try {
    const products = await getStripe().products.list({ active: true, limit: 50, expand: ['data.default_price'] })
    for (const product of products.data) {
      const planId = product.metadata?.tabup_plan
      if (!isPlanId(planId) || planId === 'free') continue
      const plan = planFromProduct(product, DEFAULT_PLANS[planId])
      if (plan) plans[planId] = plan
    }
  } catch (error) {
    console.error('[billing] failed to load plans from Stripe, using defaults:', error)
  }
  return plans
}

async function getPlanMap() {
  if (cache.value && Date.now() - cache.at < CACHE_MS) return cache.value
  let value = null
  try {
    value = await ensurePackages()
  } catch (error) {
    console.error('[billing] package store unavailable, using defaults:', error)
  }
  if (!value) value = await loadPlansFromStripe()
  cache = { at: Date.now(), value }
  return value
}

async function getPlans({ includeHidden = false } = {}) {
  const plans = sortPlans(Object.values(await getPlanMap()))
  if (includeHidden) return plans
  return plans.filter((plan) => plan.hidden !== true)
}

async function getPlan(id) {
  return (await getPlanMap())[id] || null
}

async function resolvePlanDiscount(plan) {
  if (!plan || plan.priceCents <= 0) return null
  try {
    const promo = plan.stripePromoCodeId
      ? await getActivePromoById(plan.stripePromoCodeId)
      : plan.promoCode
        ? await findActivePromoByCode(plan.promoCode)
        : null
    if (!promo) return null
    const discounted = computeDiscountedPriceCents(plan.priceCents, promo.coupon)
    if (discounted == null || discounted >= plan.priceCents) return null
    return {
      discountedPriceCents: discounted,
      stripePromoCodeId: promo.id,
      coupon: publicCouponSummary(promo),
    }
  } catch (error) {
    console.error('[billing] failed to resolve package promo for display:', error)
    return null
  }
}

/** Public plan shape for customer UI, including optional discountedPriceCents. */
async function toPublicPlan(plan) {
  const base = publicPlan(plan)
  if (!base) return base
  const discount = await resolvePlanDiscount(plan)
  return {
    ...base,
    discountedPriceCents: discount ? discount.discountedPriceCents : null,
    coupon: discount?.coupon ?? null,
  }
}

async function toPublicPlans(plans) {
  return Promise.all(plans.map((plan) => toPublicPlan(plan)))
}

function invalidatePlansCache() {
  cache = { at: 0, value: null }
}

module.exports = {
  getPlanMap,
  getPlans,
  getPlan,
  toPublicPlan,
  toPublicPlans,
  resolvePlanDiscount,
  invalidatePlansCache,
  planFromProduct,
  positiveInt,
  percentInt,
}
