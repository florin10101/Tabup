const { getStripe } = require('../stripe')

class CouponError extends Error {
  constructor(status, message) {
    super(message)
    this.name = 'CouponError'
    this.status = status
  }
}

const DURATIONS = new Set(['once', 'repeating', 'forever'])

function requireStripe() {
  if (!process.env.STRIPE_SECRET_KEY) {
    throw new CouponError(503, "Stripe isn't configured, so coupons can't be managed.")
  }
  return getStripe()
}

function wholeNumber(value, label, { min = 0, max = 100_000_000, optional = false } = {}) {
  if (value == null || value === '') {
    if (optional) return null
    throw new CouponError(400, `${label} is required.`)
  }
  const parsed = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new CouponError(400, `${label} must be a whole number from ${min.toLocaleString()} to ${max.toLocaleString()}.`)
  }
  return parsed
}

function optionalUnix(value, label) {
  if (value == null || value === '') return null
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) {
    throw new CouponError(400, `${label} must be a valid date.`)
  }
  const seconds = Math.floor(date.getTime() / 1000)
  if (seconds <= Math.floor(Date.now() / 1000)) {
    throw new CouponError(400, `${label} must be in the future.`)
  }
  return seconds
}

function serializeCoupon(coupon) {
  if (!coupon || typeof coupon === 'string') {
    return {
      id: typeof coupon === 'string' ? coupon : null,
      name: null,
      percentOff: null,
      amountOffCents: null,
      currency: null,
      duration: null,
      durationInMonths: null,
      maxRedemptions: null,
      timesRedeemed: 0,
      redeemBy: null,
      valid: null,
      createdAt: null,
    }
  }
  return {
    id: coupon.id,
    name: coupon.name || null,
    percentOff: coupon.percent_off ?? null,
    amountOffCents: coupon.amount_off ?? null,
    currency: coupon.currency || null,
    duration: coupon.duration || null,
    durationInMonths: coupon.duration_in_months ?? null,
    maxRedemptions: coupon.max_redemptions ?? null,
    timesRedeemed: coupon.times_redeemed ?? 0,
    redeemBy: coupon.redeem_by ? new Date(coupon.redeem_by * 1000).toISOString() : null,
    valid: coupon.valid !== false,
    createdAt: coupon.created ? new Date(coupon.created * 1000).toISOString() : null,
  }
}

/** Stripe API 2025-09-30+ nests coupon under promotion.coupon. */
function couponFromPromo(promo) {
  if (!promo || typeof promo !== 'object') return null
  if (promo.promotion && Object.prototype.hasOwnProperty.call(promo.promotion, 'coupon')) {
    return promo.promotion.coupon
  }
  return promo.coupon ?? null
}

function serializePromoCode(promo) {
  return {
    id: promo.id,
    code: promo.code,
    active: promo.active === true,
    maxRedemptions: promo.max_redemptions ?? null,
    timesRedeemed: promo.times_redeemed ?? 0,
    expiresAt: promo.expires_at ? new Date(promo.expires_at * 1000).toISOString() : null,
    firstTimeTransaction: promo.restrictions?.first_time_transaction === true,
    createdAt: promo.created ? new Date(promo.created * 1000).toISOString() : null,
    coupon: serializeCoupon(couponFromPromo(promo)),
  }
}

function validateCouponInput(input) {
  const name = typeof input?.name === 'string' ? input.name.trim() : ''
  if (!name || name.length > 80) {
    throw new CouponError(400, 'Enter a name of 80 characters or fewer.')
  }

  const duration = typeof input?.duration === 'string' ? input.duration.trim() : ''
  if (!DURATIONS.has(duration)) {
    throw new CouponError(400, 'Choose a duration: once, repeating, or forever.')
  }

  let durationInMonths = null
  if (duration === 'repeating') {
    durationInMonths = wholeNumber(input?.durationInMonths, 'Duration in months', { min: 1, max: 36 })
  } else if (input?.durationInMonths != null && input.durationInMonths !== '') {
    throw new CouponError(400, 'Duration in months only applies to repeating discounts.')
  }

  const percentOffRaw = input?.percentOff
  const amountOffRaw = input?.amountOffCents
  const hasPercent = percentOffRaw != null && percentOffRaw !== ''
  const hasAmount = amountOffRaw != null && amountOffRaw !== ''
  if (hasPercent === hasAmount) {
    throw new CouponError(400, 'Set either a percent off or a fixed amount off — not both.')
  }

  let percentOff = null
  let amountOffCents = null
  if (hasPercent) {
    percentOff = wholeNumber(percentOffRaw, 'Percent off', { min: 1, max: 100 })
  } else {
    amountOffCents = wholeNumber(amountOffRaw, 'Amount off', { min: 1, max: 10_000_000 })
  }

  return {
    name,
    duration,
    durationInMonths,
    percentOff,
    amountOffCents,
    currency: 'usd',
    maxRedemptions: wholeNumber(input?.maxRedemptions, 'Max redemptions', {
      min: 1,
      max: 1_000_000,
      optional: true,
    }),
    redeemBy: optionalUnix(input?.redeemBy, 'Redeem by'),
  }
}

function validatePromoCodeInput(input) {
  const code = typeof input?.code === 'string' ? input.code.trim().toUpperCase() : ''
  if (!code || code.length > 40 || !/^[A-Z0-9][A-Z0-9-]*$/.test(code)) {
    throw new CouponError(
      400,
      'Use a promo code of letters, numbers, or hyphens (40 characters or fewer).',
    )
  }

  return {
    code,
    maxRedemptions: wholeNumber(input?.maxRedemptions, 'Max redemptions', {
      min: 1,
      max: 1_000_000,
      optional: true,
    }),
    expiresAt: optionalUnix(input?.expiresAt, 'Expiration'),
    firstTimeTransaction: input?.firstTimeTransaction === true,
  }
}

async function listCoupons(deps = {}) {
  const stripe = deps.getStripe ? deps.getStripe() : requireStripe()
  try {
    const listed = await stripe.coupons.list({ limit: 100 })
    return listed.data.map(serializeCoupon)
  } catch (error) {
    if (error.status) throw error
    console.error('[billing] failed to list coupons:', error)
    throw new CouponError(502, "Couldn't load coupons from Stripe. Try again.")
  }
}

async function createCoupon(input, deps = {}) {
  const fields = validateCouponInput(input)
  const stripe = deps.getStripe ? deps.getStripe() : requireStripe()

  try {
    const payload = {
      name: fields.name,
      duration: fields.duration,
      metadata: { tabup_source: 'admin' },
    }
    if (fields.percentOff != null) payload.percent_off = fields.percentOff
    if (fields.amountOffCents != null) {
      payload.amount_off = fields.amountOffCents
      payload.currency = fields.currency
    }
    if (fields.durationInMonths != null) payload.duration_in_months = fields.durationInMonths
    if (fields.maxRedemptions != null) payload.max_redemptions = fields.maxRedemptions
    if (fields.redeemBy != null) payload.redeem_by = fields.redeemBy

    const coupon = await stripe.coupons.create(payload)
    return serializeCoupon(coupon)
  } catch (error) {
    if (error.status) throw error
    if (error?.type === 'StripeInvalidRequestError' || error?.raw?.type === 'invalid_request_error') {
      throw new CouponError(400, error.message || 'Stripe rejected this coupon.')
    }
    console.error('[billing] failed to create coupon:', error)
    throw new CouponError(502, "Couldn't create this coupon in Stripe. Try again.")
  }
}

async function getCoupon(couponId, deps = {}) {
  const id = typeof couponId === 'string' ? couponId.trim() : ''
  if (!id) throw new CouponError(400, 'Coupon id is required.')
  const stripe = deps.getStripe ? deps.getStripe() : requireStripe()
  try {
    return serializeCoupon(await stripe.coupons.retrieve(id))
  } catch (error) {
    if (error?.code === 'resource_missing' || error?.raw?.code === 'resource_missing') {
      throw new CouponError(404, 'Coupon not found.')
    }
    if (error.status) throw error
    console.error('[billing] failed to load coupon:', error)
    throw new CouponError(502, "Couldn't load this coupon from Stripe. Try again.")
  }
}

async function deleteCoupon(couponId, deps = {}) {
  const id = typeof couponId === 'string' ? couponId.trim() : ''
  if (!id) throw new CouponError(400, 'Coupon id is required.')
  const stripe = deps.getStripe ? deps.getStripe() : requireStripe()
  try {
    const deleted = await stripe.coupons.del(id)
    return { id: deleted?.id || id, deleted: true }
  } catch (error) {
    if (error.status) throw error
    if (error?.code === 'resource_missing' || error?.raw?.code === 'resource_missing') {
      throw new CouponError(404, 'Coupon not found.')
    }
    if (error?.type === 'StripeInvalidRequestError' || error?.raw?.type === 'invalid_request_error') {
      throw new CouponError(400, error.message || 'Stripe rejected deleting this coupon.')
    }
    console.error('[billing] failed to delete coupon:', error)
    throw new CouponError(502, "Couldn't delete this coupon in Stripe. Try again.")
  }
}

async function listPromoCodes({ couponId, active } = {}, deps = {}) {
  const stripe = deps.getStripe ? deps.getStripe() : requireStripe()
  try {
    const params = {
      limit: 100,
      expand: ['data.promotion.coupon'],
    }
    if (couponId) params.coupon = couponId
    if (active === true || active === false) params.active = active
    const listed = await stripe.promotionCodes.list(params)
    return listed.data.map(serializePromoCode)
  } catch (error) {
    if (error.status) throw error
    console.error('[billing] failed to list promo codes:', error)
    throw new CouponError(502, "Couldn't load promo codes from Stripe. Try again.")
  }
}

async function createPromoCode(couponId, input, deps = {}) {
  const id = typeof couponId === 'string' ? couponId.trim() : ''
  if (!id) throw new CouponError(400, 'Coupon id is required.')

  const fields = validatePromoCodeInput(input)
  const stripe = deps.getStripe ? deps.getStripe() : requireStripe()

  try {
    // Ensure the coupon exists before creating a code against it.
    const coupon = await stripe.coupons.retrieve(id)
    if (coupon.valid === false) {
      throw new CouponError(400, 'This coupon is no longer valid, so a promo code can’t be added.')
    }

    const promoPayload = {
      promotion: { type: 'coupon', coupon: id },
      code: fields.code,
      active: true,
      metadata: { tabup_source: 'admin' },
    }
    if (fields.maxRedemptions != null) promoPayload.max_redemptions = fields.maxRedemptions
    if (fields.expiresAt != null) promoPayload.expires_at = fields.expiresAt
    if (fields.firstTimeTransaction) {
      promoPayload.restrictions = { first_time_transaction: true }
    }

    const promo = await stripe.promotionCodes.create(promoPayload)
    return serializePromoCode({
      ...promo,
      promotion: { type: 'coupon', coupon },
    })
  } catch (error) {
    if (error.status) throw error
    if (error?.code === 'resource_missing' || error?.raw?.code === 'resource_missing') {
      throw new CouponError(404, 'Coupon not found.')
    }
    if (error?.code === 'resource_already_exists' || error?.raw?.code === 'resource_already_exists') {
      throw new CouponError(409, 'That promo code already exists in Stripe.')
    }
    if (error?.type === 'StripeInvalidRequestError' || error?.raw?.type === 'invalid_request_error') {
      throw new CouponError(400, error.message || 'Stripe rejected this promo code.')
    }
    console.error('[billing] failed to create promo code:', error)
    throw new CouponError(502, "Couldn't create this promo code in Stripe. Try again.")
  }
}

/**
 * Look up an active Stripe promotion code by its customer-facing code string.
 * @returns {Promise<{ id: string, code: string, expires_at: number|null, coupon: object } | null>}
 */
async function findActivePromoByCode(code, deps = {}) {
  const trimmed = typeof code === 'string' ? code.trim() : ''
  if (!trimmed) return null
  const stripe = deps.getStripe ? deps.getStripe() : requireStripe()
  try {
    const listed = await stripe.promotionCodes.list({
      code: trimmed,
      active: true,
      limit: 1,
      expand: ['data.promotion.coupon'],
    })
    const promo = listed.data[0]
    if (!promo || promo.active !== true) return null
    let coupon = couponFromPromo(promo)
    if (typeof coupon === 'string') {
      coupon = await stripe.coupons.retrieve(coupon)
    }
    if (!coupon || coupon.valid === false) return null
    return { id: promo.id, code: promo.code, expires_at: promo.expires_at ?? null, coupon }
  } catch (error) {
    if (error.status) throw error
    console.error('[billing] failed to look up promo code:', error)
    throw new CouponError(502, "Couldn't verify this promo code in Stripe. Try again.")
  }
}

async function getActivePromoById(promoId, deps = {}) {
  const id = typeof promoId === 'string' ? promoId.trim() : ''
  if (!id) return null
  const stripe = deps.getStripe ? deps.getStripe() : requireStripe()
  try {
    const promo = await stripe.promotionCodes.retrieve(id, { expand: ['promotion.coupon'] })
    if (!promo || promo.active !== true) return null
    let coupon = couponFromPromo(promo)
    if (typeof coupon === 'string') {
      coupon = await stripe.coupons.retrieve(coupon)
    }
    if (!coupon || coupon.valid === false) return null
    return { id: promo.id, code: promo.code, expires_at: promo.expires_at ?? null, coupon }
  } catch (error) {
    if (error?.code === 'resource_missing' || error?.raw?.code === 'resource_missing') {
      return null
    }
    if (error.status) throw error
    console.error('[billing] failed to load promo code:', error)
    throw new CouponError(502, "Couldn't load this promo code from Stripe. Try again.")
  }
}

function toMillis(value) {
  if (value == null || value === '') return null
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value < 1e12 ? value * 1000 : value
  }
  const time = new Date(value).getTime()
  return Number.isFinite(time) ? time : null
}

/** Customer-facing coupon facts for a resolved promotion code. */
function publicCouponSummary(promo) {
  if (!promo || typeof promo !== 'object') return null
  const coupon = promo.coupon && typeof promo.coupon === 'object' ? promo.coupon : null
  if (!coupon) return null

  const code = typeof promo.code === 'string' && promo.code.trim() ? promo.code.trim() : null
  const name = typeof coupon.name === 'string' && coupon.name.trim() ? coupon.name.trim() : null
  const percentRaw = coupon.percent_off ?? coupon.percentOff
  const percentOff = percentRaw == null || percentRaw === '' ? null : Number(percentRaw)
  const times = [promo.expiresAt, promo.expires_at, coupon.redeemBy, coupon.redeem_by]
    .map(toMillis)
    .filter((time) => time != null)

  return {
    code,
    name,
    percentOff: Number.isFinite(percentOff) ? percentOff : null,
    expiresAt: times.length ? new Date(Math.min(...times)).toISOString() : null,
  }
}

/** Apply a Stripe coupon to a price in cents. Returns null if the coupon can't be applied. */
function computeDiscountedPriceCents(priceCents, coupon) {
  const price = Math.max(0, Math.trunc(Number(priceCents) || 0))
  if (!coupon || typeof coupon !== 'object' || coupon.valid === false) return null
  if (coupon.percent_off != null) {
    const pct = Number(coupon.percent_off)
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) return null
    return Math.max(0, Math.round(price * (1 - pct / 100)))
  }
  if (coupon.amount_off != null) {
    const off = Math.trunc(Number(coupon.amount_off))
    if (!Number.isFinite(off) || off < 0) return null
    return Math.max(0, price - off)
  }
  return null
}

async function updatePromoCode(id, input, deps = {}) {
  const promoId = typeof id === 'string' ? id.trim() : ''
  if (!promoId) throw new CouponError(400, 'Promo code id is required.')

  const patch = {}
  if (Object.prototype.hasOwnProperty.call(input || {}, 'active')) {
    if (typeof input.active !== 'boolean') {
      throw new CouponError(400, 'Active must be true or false.')
    }
    patch.active = input.active
  }
  if (Object.keys(patch).length === 0) {
    throw new CouponError(400, 'Nothing to update.')
  }

  const stripe = deps.getStripe ? deps.getStripe() : requireStripe()
  try {
    const promo = await stripe.promotionCodes.update(promoId, {
      ...patch,
      expand: ['promotion.coupon'],
    })
    let coupon = couponFromPromo(promo)
    if (typeof coupon === 'string') {
      coupon = await stripe.coupons.retrieve(coupon)
    }
    return serializePromoCode({
      ...promo,
      promotion: { type: 'coupon', coupon },
    })
  } catch (error) {
    if (error.status) throw error
    if (error?.code === 'resource_missing' || error?.raw?.code === 'resource_missing') {
      throw new CouponError(404, 'Promo code not found.')
    }
    if (error?.type === 'StripeInvalidRequestError' || error?.raw?.type === 'invalid_request_error') {
      throw new CouponError(400, error.message || 'Stripe rejected this update.')
    }
    console.error('[billing] failed to update promo code:', error)
    throw new CouponError(502, "Couldn't update this promo code in Stripe. Try again.")
  }
}

module.exports = {
  CouponError,
  serializeCoupon,
  serializePromoCode,
  validateCouponInput,
  validatePromoCodeInput,
  listCoupons,
  createCoupon,
  getCoupon,
  deleteCoupon,
  listPromoCodes,
  createPromoCode,
  updatePromoCode,
  findActivePromoByCode,
  getActivePromoById,
  publicCouponSummary,
  computeDiscountedPriceCents,
}
