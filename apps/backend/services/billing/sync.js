const { getStripe } = require('../stripe')
const { recordActivitySafely } = require('../activity-log')
const { getPlanMap } = require('./catalog')
const { packageSubscribeDetails } = require('./subscribe-activity')
const { findSubscriptionByCustomer, getSubscription, upsertSubscription } = require('./store')
const { isPackageId } = require('./plans')

const LIVE_STATUSES = new Set(['active', 'trialing', 'past_due'])

function toIso(seconds) {
  return typeof seconds === 'number' ? new Date(seconds * 1000).toISOString() : null
}

async function planIdForPrice(price) {
  if (!price) return null
  const plans = await getPlanMap()
  const match = Object.values(plans).find((plan) => plan.stripePriceId === price.id)
  if (match) return match.id

  const productId = typeof price.product === 'string' ? price.product : price.product.id
  const product = await getStripe().products.retrieve(productId)
  const tag = product.metadata?.tabup_plan
  return isPackageId(tag) ? tag : null
}

async function ensureStripeCustomer(userId, email) {
  const existing = await getSubscription(userId)
  if (existing?.stripe_customer_id) return existing.stripe_customer_id

  const customer = await getStripe().customers.create(
    { email: email ?? undefined, metadata: { user_id: userId } },
    { idempotencyKey: `tabup-customer-${userId}` },
  )
  await upsertSubscription(userId, { stripe_customer_id: customer.id })
  return customer.id
}

async function resolveUserId(customerId, hint) {
  if (hint) return hint
  const row = await findSubscriptionByCustomer(customerId)
  if (row) return row.user_id
  const customer = await getStripe().customers.retrieve(customerId)
  if (customer.deleted) return null
  return customer.metadata?.user_id ?? null
}

async function pendingDowngrade(subscription) {
  const scheduleRef = subscription.schedule
  if (!scheduleRef) return { scheduleId: null, pendingPlan: null, pendingAt: null }

  const scheduleId = typeof scheduleRef === 'string' ? scheduleRef : scheduleRef.id
  const schedule = await getStripe().subscriptionSchedules.retrieve(scheduleId, { expand: ['phases.items.price'] })
  const upcoming = schedule.phases.find((phase) => phase.start_date * 1000 > Date.now())
  const nextPrice = upcoming?.items[0]?.price
  const pendingPlan =
    nextPrice && typeof nextPrice !== 'string' && !('deleted' in nextPrice) ? await planIdForPrice(nextPrice) : null

  return {
    scheduleId,
    pendingPlan,
    pendingAt: pendingPlan && upcoming ? toIso(upcoming.start_date) : null,
  }
}

function subscriptionPatchForStripeSync(previous, { live, customerId, inactiveStatus = 'canceled', planPatch = null }) {
  if (!live) {
    if (previous?.managed_by === 'admin') {
      return {
        stripe_customer_id: customerId,
        stripe_subscription_id: null,
        pending_plan_id: null,
        pending_change_at: null,
        stripe_schedule_id: null,
      }
    }
    return {
      stripe_customer_id: customerId,
      stripe_subscription_id: null,
      plan_id: 'free',
      status: inactiveStatus,
      current_period_start: null,
      current_period_end: null,
      cancel_at_period_end: false,
      pending_plan_id: null,
      pending_change_at: null,
      stripe_schedule_id: null,
      managed_by: null,
      assigned_by: null,
      assigned_at: null,
    }
  }

  return {
    ...planPatch,
    stripe_customer_id: customerId,
    managed_by: null,
    assigned_by: null,
    assigned_at: null,
  }
}

async function applySubscription(userId, subscription) {
  const customerId = typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id
  const item = subscription.items.data[0]
  const planId = await planIdForPrice(item?.price)
  const previous = await getSubscription(userId)

  if (!LIVE_STATUSES.has(subscription.status) || !planId) {
    return upsertSubscription(userId, subscriptionPatchForStripeSync(previous, {
      live: false,
      customerId,
      inactiveStatus: subscription.status === 'incomplete' ? 'incomplete' : 'canceled',
    }))
  }

  const pending = await pendingDowngrade(subscription)
  const saved = await upsertSubscription(userId, subscriptionPatchForStripeSync(previous, {
    live: true,
    customerId,
    planPatch: {
      stripe_subscription_id: subscription.id,
      plan_id: planId,
      status: subscription.status,
      current_period_start: toIso(item.current_period_start),
      current_period_end: toIso(item.current_period_end),
      cancel_at_period_end: subscription.cancel_at_period_end || !!subscription.cancel_at,
      pending_plan_id: pending.pendingPlan,
      pending_change_at: pending.pendingAt,
      stripe_schedule_id: pending.scheduleId,
    },
  }))
  const activity = packageSubscribeDetails(previous, planId, subscription.id)
  if (activity) await recordActivitySafely(userId, activity)
  return saved
}

async function syncCustomer(customerId, userIdHint) {
  const userId = await resolveUserId(customerId, userIdHint)
  if (!userId) {
    console.error('[billing] no user found for Stripe customer', customerId)
    return null
  }

  const list = await getStripe().subscriptions.list({
    customer: customerId,
    status: 'all',
    limit: 10,
    expand: ['data.items.data.price'],
  })

  const live = list.data.filter((subscription) => LIVE_STATUSES.has(subscription.status)).sort((a, b) => b.created - a.created)[0]
  if (live) return applySubscription(userId, live)

  const existing = await getSubscription(userId)
  return upsertSubscription(userId, subscriptionPatchForStripeSync(existing, {
    live: false,
    customerId,
    inactiveStatus: existing?.status === 'incomplete' ? 'incomplete' : 'canceled',
  }))
}

module.exports = {
  ensureStripeCustomer,
  applySubscription,
  syncCustomer,
  subscriptionPatchForStripeSync,
}
