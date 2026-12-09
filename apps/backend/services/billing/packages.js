const { db } = require('../../config/firebase')
const { getStripe } = require('../stripe')
const { CouponError, findActivePromoByCode } = require('./coupons')
const { DEFAULT_PLANS, PLAN_ORDER, isPackageId, isPlanId, sortPlans } = require('./plans')

const COLLECTION = 'billing_packages'
const SUBSCRIPTIONS = 'subscriptions'
const LIVE_STATUSES = new Set(['active', 'trialing', 'past_due'])
const LIMIT_FIELDS = [
  ['aiScansPerMonth', 'AI scans'],
  ['activeSignals', 'active Signals'],
  ['signalCreationsPerMonth', 'Signal creations'],
  ['assistantInputTokensPerMonth', 'AI Assistant input tokens'],
  ['assistantOutputTokensPerMonth', 'AI Assistant output tokens'],
  ['semanticSearchesPerMonth', 'AI deep searches'],
]

const PERCENT_FIELDS = [
  ['assistantInputDailyPercent', 'AI Assistant input daily percent'],
  ['assistantOutputDailyPercent', 'AI Assistant output daily percent'],
]

class PackageError extends Error {
  constructor(status, message) {
    super(message)
    this.name = 'PackageError'
    this.status = status
  }
}

let seeding = null

function wholeNumber(value, fallback) {
  const parsed = typeof value === 'number' ? value : Number.parseInt(value ?? '', 10)
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback
}

function defaultSort(id) {
  const index = PLAN_ORDER.indexOf(id)
  return index >= 0 ? index : 100
}

function cleanFeatures(value, fallback) {
  if (!Array.isArray(value)) return [...fallback]
  return value.map((item) => String(item).trim()).filter(Boolean)
}

function packageFromDoc(id, data = {}) {
  if (!isPackageId(id)) return null
  const fallback = DEFAULT_PLANS[id]
  const limits = data.limits || {}
  const limitFallback = fallback?.limits || {
    aiScansPerMonth: 0,
    activeSignals: 0,
    signalCreationsPerMonth: 0,
    assistantInputTokensPerMonth: 0,
    assistantOutputTokensPerMonth: 0,
    assistantInputDailyPercent: 15,
    assistantOutputDailyPercent: 15,
    semanticSearchesPerMonth: 0,
  }
  const legacyQueries = wholeNumber(limits.assistantQueriesPerMonth, null)
  return {
    id,
    name: typeof data.name === 'string' && data.name.trim() ? data.name.trim() : (fallback?.name || id),
    priceCents: id === 'free' ? 0 : wholeNumber(data.priceCents, fallback?.priceCents ?? 0),
    sortOrder: data.sortOrder == null || data.sortOrder === ''
      ? defaultSort(id)
      : (Number.isInteger(Number(data.sortOrder)) ? Number(data.sortOrder) : defaultSort(id)),
    popular: data.popular === true,
    features: cleanFeatures(data.features, fallback?.features || []),
    limits: {
      aiScansPerMonth: wholeNumber(limits.aiScansPerMonth, limitFallback.aiScansPerMonth),
      activeSignals: wholeNumber(limits.activeSignals, limitFallback.activeSignals),
      signalCreationsPerMonth: wholeNumber(limits.signalCreationsPerMonth, limitFallback.signalCreationsPerMonth),
      assistantInputTokensPerMonth: wholeNumber(
        limits.assistantInputTokensPerMonth,
        legacyQueries != null ? legacyQueries * 1500 : limitFallback.assistantInputTokensPerMonth,
      ),
      assistantOutputTokensPerMonth: wholeNumber(
        limits.assistantOutputTokensPerMonth,
        legacyQueries != null ? legacyQueries * 500 : limitFallback.assistantOutputTokensPerMonth,
      ),
      assistantInputDailyPercent: percentNumber(
        limits.assistantInputDailyPercent,
        limitFallback.assistantInputDailyPercent,
      ),
      assistantOutputDailyPercent: percentNumber(
        limits.assistantOutputDailyPercent,
        limitFallback.assistantOutputDailyPercent,
      ),
      semanticSearchesPerMonth: wholeNumber(limits.semanticSearchesPerMonth, limitFallback.semanticSearchesPerMonth),
    },
    stripeProductId: data.stripeProductId || null,
    stripePriceId: data.stripePriceId || null,
    promoCode: typeof data.promoCode === 'string' && data.promoCode.trim() ? data.promoCode.trim() : null,
    stripePromoCodeId:
      typeof data.stripePromoCodeId === 'string' && data.stripePromoCodeId.trim()
        ? data.stripePromoCodeId.trim()
        : null,
    hidden: data.hidden === true,
    createdAt: data.createdAt || null,
    updatedAt: data.updatedAt || null,
  }
}

/**
 * Resolve an optional package promo code against Stripe.
 * Empty / free packages clear the promo. Invalid codes reject the write.
 */
async function resolvePackagePromo(input, { isFree }) {
  const raw = typeof input?.promoCode === 'string' ? input.promoCode.trim() : ''
  if (!raw || isFree) {
    return { promoCode: null, stripePromoCodeId: null }
  }
  if (raw.length > 50) {
    throw new PackageError(400, 'Promo codes must be 50 characters or fewer.')
  }
  try {
    const promo = await findActivePromoByCode(raw)
    if (!promo) {
      throw new PackageError(400, 'That promo code was not found or is inactive in Stripe.')
    }
    return { promoCode: promo.code, stripePromoCodeId: promo.id }
  } catch (error) {
    if (error instanceof PackageError) throw error
    if (error instanceof CouponError) {
      throw new PackageError(error.status, error.message)
    }
    throw error
  }
}

function percentNumber(value, fallback) {
  const parsed = typeof value === 'number' ? value : Number.parseInt(value ?? '', 10)
  return Number.isInteger(parsed) && parsed >= 0 && parsed <= 100 ? parsed : fallback
}

function readLimit(value, label) {
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 100_000_000) {
    throw new PackageError(400, `${label} must be a whole number from 0 to 100,000,000.`)
  }
  return parsed
}

function readPercent(value, label) {
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 100) {
    throw new PackageError(400, `${label} must be a whole number from 0 to 100.`)
  }
  return parsed
}

function validatePackageWrite(input, { isFree }) {
  const name = typeof input?.name === 'string' ? input.name.trim() : ''
  if (!name || name.length > 40) {
    throw new PackageError(400, 'Enter a package name of 40 characters or fewer.')
  }

  let priceCents = 0
  if (isFree) {
    if (input?.priceCents != null && Number(input.priceCents) !== 0) {
      throw new PackageError(400, 'The free package stays at $0.')
    }
  } else {
    priceCents = Number(input?.priceCents)
    if (!Number.isInteger(priceCents) || priceCents < 50 || priceCents > 10_000_000) {
      throw new PackageError(400, 'Enter a monthly price of at least $0.50.')
    }
  }

  const sortOrder = Number(input?.sortOrder)
  if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 999) {
    throw new PackageError(400, 'Order must be a whole number from 0 to 999.')
  }

  const features = Array.isArray(input?.features) ? input.features.map((item) => String(item).trim()).filter(Boolean) : []
  if (features.length > 12 || features.some((feature) => feature.length > 120)) {
    throw new PackageError(400, 'Use up to 12 features, with each line 120 characters or fewer.')
  }

  if (isFree && input?.hidden === true) {
    throw new PackageError(400, 'The free package stays visible to customers.')
  }

  const source = input?.limits || {}
  const limits = {}
  for (const [field, label] of LIMIT_FIELDS) {
    limits[field] = readLimit(source[field], label)
  }
  for (const [field, label] of PERCENT_FIELDS) {
    limits[field] = readPercent(source[field], label)
  }

  return {
    name,
    priceCents,
    sortOrder,
    popular: input?.popular === true,
    hidden: isFree ? false : input?.hidden === true,
    features,
    limits,
  }
}

function stripeMetadata(pkg) {
  return {
    tabup_plan: pkg.id,
    ai_scans_per_month: String(pkg.limits.aiScansPerMonth),
    active_signals: String(pkg.limits.activeSignals),
    signal_creations_per_month: String(pkg.limits.signalCreationsPerMonth),
    assistant_input_tokens_per_month: String(pkg.limits.assistantInputTokensPerMonth),
    assistant_output_tokens_per_month: String(pkg.limits.assistantOutputTokensPerMonth),
    assistant_input_daily_percent: String(pkg.limits.assistantInputDailyPercent),
    assistant_output_daily_percent: String(pkg.limits.assistantOutputDailyPercent),
    semantic_searches_per_month: String(pkg.limits.semanticSearchesPerMonth),
    features: pkg.features.join('|').slice(0, 450),
  }
}

function priceIdOf(price) {
  if (!price || typeof price === 'string') return typeof price === 'string' ? price : null
  return price.id || null
}

async function syncStripe(pkg) {
  if (pkg.id === 'free' || pkg.priceCents === 0) {
    return { stripeProductId: null, stripePriceId: null }
  }
  if (!process.env.STRIPE_SECRET_KEY) {
    throw new PackageError(503, "Stripe isn't configured, so a paid package can't be saved.")
  }

  const stripe = getStripe()
  const metadata = stripeMetadata(pkg)
  const name = `Tab Up ${pkg.name}`

  try {
    let product = null
    if (pkg.stripeProductId) {
      try {
        product = await stripe.products.retrieve(pkg.stripeProductId, { expand: ['default_price'] })
      } catch (error) {
        if (error.code !== 'resource_missing') throw error
      }
    }
    if (!product || product.deleted) {
      const listed = await stripe.products.list({ active: true, limit: 100, expand: ['data.default_price'] })
      product = listed.data.find((item) => item.metadata?.tabup_plan === pkg.id) || null
    }

    if (!product || product.deleted) {
      const created = await stripe.products.create({ name, metadata })
      const price = await stripe.prices.create({
        product: created.id,
        currency: 'usd',
        unit_amount: pkg.priceCents,
        recurring: { interval: 'month' },
      })
      await stripe.products.update(created.id, { default_price: price.id })
      return { stripeProductId: created.id, stripePriceId: price.id }
    }

    const current = product.default_price
    const samePrice = current
      && typeof current !== 'string'
      && current.active
      && current.unit_amount === pkg.priceCents
      && current.recurring?.interval === 'month'
    let priceId = samePrice ? current.id : null
    if (!priceId) {
      const price = await stripe.prices.create({
        product: product.id,
        currency: 'usd',
        unit_amount: pkg.priceCents,
        recurring: { interval: 'month' },
      })
      priceId = price.id
      const previousId = priceIdOf(current)
      if (previousId && previousId !== priceId) {
        await stripe.prices.update(previousId, { active: false }).catch((error) => {
          console.error('[billing] failed to archive the previous price:', error)
        })
      }
    }

    await stripe.products.update(product.id, { name, active: true, metadata, default_price: priceId })
    return { stripeProductId: product.id, stripePriceId: priceId }
  } catch (error) {
    if (error.status) throw error
    console.error('[billing] stripe package sync failed:', error)
    throw new PackageError(502, "Couldn't update this package in Stripe. Try again.")
  }
}

function adoptedFromProduct(product) {
  const planId = product.metadata?.tabup_plan
  if (!isPlanId(planId) || planId === 'free') return null
  const price = product.default_price
  if (!price || typeof price === 'string' || !price.active || price.unit_amount == null) return null
  if (price.recurring?.interval !== 'month') return null
  const fallback = DEFAULT_PLANS[planId]
  const meta = product.metadata || {}
  const features = meta.features
    ? meta.features.split('|').map((feature) => feature.trim()).filter(Boolean)
    : fallback.features
  return {
    planId,
    name: String(product.name || '').replace(/^Tab Up\s+/i, '') || fallback.name,
    priceCents: price.unit_amount,
    features,
    limits: {
      aiScansPerMonth: wholeNumber(meta.ai_scans_per_month, fallback.limits.aiScansPerMonth),
      activeSignals: wholeNumber(meta.active_signals, fallback.limits.activeSignals),
      signalCreationsPerMonth: wholeNumber(meta.signal_creations_per_month, fallback.limits.signalCreationsPerMonth),
      assistantInputTokensPerMonth: wholeNumber(
        meta.assistant_input_tokens_per_month,
        (() => {
          const legacy = wholeNumber(meta.assistant_queries_per_month, null)
          return legacy != null ? legacy * 1500 : fallback.limits.assistantInputTokensPerMonth
        })(),
      ),
      assistantOutputTokensPerMonth: wholeNumber(
        meta.assistant_output_tokens_per_month,
        (() => {
          const legacy = wholeNumber(meta.assistant_queries_per_month, null)
          return legacy != null ? legacy * 500 : fallback.limits.assistantOutputTokensPerMonth
        })(),
      ),
      assistantInputDailyPercent: percentNumber(
        meta.assistant_input_daily_percent,
        fallback.limits.assistantInputDailyPercent,
      ),
      assistantOutputDailyPercent: percentNumber(
        meta.assistant_output_daily_percent,
        fallback.limits.assistantOutputDailyPercent,
      ),
      semanticSearchesPerMonth: wholeNumber(meta.semantic_searches_per_month, fallback.limits.semanticSearchesPerMonth),
    },
    stripeProductId: product.id,
    stripePriceId: price.id,
  }
}

async function adoptStripeProducts() {
  if (!process.env.STRIPE_SECRET_KEY) return {}
  try {
    const products = await getStripe().products.list({ active: true, limit: 100, expand: ['data.default_price'] })
    const found = {}
    for (const product of products.data) {
      const adopted = adoptedFromProduct(product)
      if (adopted && !found[adopted.planId]) found[adopted.planId] = adopted
    }
    return found
  } catch (error) {
    console.error('[billing] could not adopt existing Stripe packages:', error)
    return {}
  }
}

function recordFromDefault(id, adopted) {
  const base = DEFAULT_PLANS[id]
  const now = new Date().toISOString()
  return {
    name: adopted?.name || base.name,
    priceCents: id === 'free' ? 0 : (adopted?.priceCents ?? base.priceCents),
    sortOrder: PLAN_ORDER.indexOf(id),
    popular: base.popular === true,
    features: adopted?.features || [...base.features],
    limits: { ...(adopted?.limits || base.limits) },
    stripeProductId: adopted?.stripeProductId || null,
    stripePriceId: adopted?.stripePriceId || null,
    promoCode: null,
    stripePromoCodeId: null,
    hidden: false,
    createdAt: now,
    updatedAt: now,
  }
}

async function readAll() {
  const snap = await db.collection(COLLECTION).get()
  if (snap.empty) return null
  const map = {}
  for (const doc of snap.docs) {
    const pkg = packageFromDoc(doc.id, doc.data())
    if (pkg) map[pkg.id] = pkg
  }
  if (!map.free) {
    const record = recordFromDefault('free', null)
    await db.collection(COLLECTION).doc('free').set(record)
    map.free = packageFromDoc('free', record)
  }
  return map
}

async function seedDefaults() {
  const adopted = await adoptStripeProducts()
  const batch = db.batch()
  for (const id of PLAN_ORDER) {
    batch.set(db.collection(COLLECTION).doc(id), recordFromDefault(id, adopted[id]))
  }
  await batch.commit()
}

async function ensurePackages() {
  const existing = await readAll()
  if (existing) return existing
  if (!seeding) {
    seeding = seedDefaults().finally(() => {
      seeding = null
    })
  }
  await seeding
  const seeded = await readAll()
  if (!seeded) throw new PackageError(500, "Couldn't store the default packages.")
  return seeded
}

async function listPackages() {
  return sortPlans(Object.values(await ensurePackages()))
}

async function createPackage(input) {
  const id = typeof input?.id === 'string' ? input.id.trim() : ''
  if (!isPackageId(id)) {
    throw new PackageError(400, 'Use a short id: lowercase letters, numbers, and underscores.')
  }
  if (id === 'free') throw new PackageError(400, 'The free package already exists.')

  const ref = db.collection(COLLECTION).doc(id)
  const existing = await ref.get()
  if (existing.exists) throw new PackageError(409, 'A package with this id already exists.')

  const fields = validatePackageWrite(input, { isFree: false })
  const promo = await resolvePackagePromo(input, { isFree: false })
  const stripeIds = await syncStripe({ id, ...fields, stripeProductId: null, stripePriceId: null })
  const now = new Date().toISOString()
  const record = { ...fields, ...promo, ...stripeIds, createdAt: now, updatedAt: now }
  await ref.set(record)
  return packageFromDoc(id, record)
}

async function updatePackage(id, input) {
  if (!isPackageId(id)) throw new PackageError(400, 'Unknown package.')
  const ref = db.collection(COLLECTION).doc(id)
  const existing = await ref.get()
  if (!existing.exists) throw new PackageError(404, 'Package not found.')

  const current = packageFromDoc(id, existing.data())
  const isFree = id === 'free'
  const fields = validatePackageWrite(input, { isFree })
  const promo = await resolvePackagePromo(input, { isFree })
  const stripeIds = await syncStripe({
    id,
    ...fields,
    stripeProductId: current.stripeProductId,
    stripePriceId: current.stripePriceId,
  })
  const record = {
    ...fields,
    ...promo,
    ...stripeIds,
    createdAt: current.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
  await ref.set(record)
  return packageFromDoc(id, record)
}

async function packageInUse(id) {
  const [current, pending] = await Promise.all([
    db.collection(SUBSCRIPTIONS).where('plan_id', '==', id).select('status').get(),
    db.collection(SUBSCRIPTIONS).where('pending_plan_id', '==', id).limit(1).get(),
  ])
  if (!pending.empty) return true
  return current.docs.some((doc) => LIVE_STATUSES.has(doc.get('status')))
}

async function removePackage(id) {
  if (!isPackageId(id)) throw new PackageError(400, 'Unknown package.')
  if (id === 'free') throw new PackageError(400, "The free package can't be removed.")

  const ref = db.collection(COLLECTION).doc(id)
  const existing = await ref.get()
  if (!existing.exists) throw new PackageError(404, 'Package not found.')
  if (await packageInUse(id)) {
    throw new PackageError(409, 'People are still on this package. Move them to another package before removing it.')
  }

  const current = packageFromDoc(id, existing.data())
  if (current.stripeProductId && process.env.STRIPE_SECRET_KEY) {
    try {
      await getStripe().products.update(current.stripeProductId, { active: false })
    } catch (error) {
      console.error('[billing] failed to archive Stripe product:', error)
      throw new PackageError(502, "Couldn't remove this package from Stripe. Try again.")
    }
  }
  await ref.delete()
  return { id }
}

module.exports = {
  COLLECTION,
  PackageError,
  packageFromDoc,
  validatePackageWrite,
  resolvePackagePromo,
  listPackages,
  createPackage,
  updatePackage,
  removePackage,
  ensurePackages,
}
