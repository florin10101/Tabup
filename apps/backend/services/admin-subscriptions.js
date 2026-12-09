const { auth } = require('../config/firebase')
const { ACTIVITY_ACTIONS, ACTIVITY_OUTCOMES, ACTIVITY_SOURCES, recordActivitySafely } = require('./activity-log')
const { getPlan } = require('./billing/catalog')
const { isPackageId } = require('./billing/plans')
const { getSubscription, upsertSubscription } = require('./billing/store')
const { syncCustomer } = require('./billing/sync')
const { getStripe } = require('./stripe')

const PAID_STATUSES = new Set(['active', 'trialing', 'past_due'])

class AdminSubscriptionError extends Error {
  constructor(status, message) {
    super(message)
    this.name = 'AdminSubscriptionError'
    this.status = status
  }
}

function parseEndsAt(value, now) {
  if (value == null || value === '') return null
  if (typeof value !== 'string') throw new AdminSubscriptionError(400, 'Enter a valid end date.')
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) throw new AdminSubscriptionError(400, 'Enter a valid end date.')
  if (date.getTime() <= now.getTime()) {
    throw new AdminSubscriptionError(400, 'The end date must be in the future.')
  }
  const max = new Date(now.getTime())
  max.setUTCFullYear(max.getUTCFullYear() + 3)
  if (date.getTime() > max.getTime()) {
    throw new AdminSubscriptionError(400, 'The end date must be within 3 years.')
  }
  return date.toISOString()
}

function requireActor(actorUid) {
  const actor = typeof actorUid === 'string' ? actorUid.trim() : ''
  if (!actor) throw new AdminSubscriptionError(400, 'Missing administrator.')
  return actor
}

async function loadUser(userId) {
  const uid = String(userId || '').trim()
  if (!uid) throw new AdminSubscriptionError(400, 'A user ID is required.')
  try {
    await auth.getUser(uid)
  } catch (error) {
    if (error.code === 'auth/user-not-found') throw new AdminSubscriptionError(404, 'User not found.')
    throw error
  }
  return uid
}

async function recordAdminBilling(userId, planId, providerRef) {
  await recordActivitySafely(userId, {
    action: ACTIVITY_ACTIONS.BILLING_ADMIN_UPDATE,
    outcome: ACTIVITY_OUTCOMES.SUCCESS,
    source: ACTIVITY_SOURCES.ADMIN,
    resourceId: planId,
    providerRef,
  })
}

async function releaseSchedule(stripe, subscription) {
  if (!subscription?.schedule) return
  const id = typeof subscription.schedule === 'string' ? subscription.schedule : subscription.schedule.id
  await stripe.subscriptionSchedules.release(id)
}

function stripeClient(deps) {
  return deps.getStripe ? deps.getStripe() : getStripe()
}

async function cancelStripeSubscription(stripe, subscriptionId) {
  try {
    await stripe.subscriptions.cancel(subscriptionId)
  } catch (error) {
    if (error?.code === 'resource_missing') return
    throw new AdminSubscriptionError(502, "Couldn't cancel the Stripe subscription.")
  }
}

function clearedGrant(extra = {}) {
  return {
    stripe_subscription_id: null,
    plan_id: 'free',
    status: 'canceled',
    current_period_start: null,
    current_period_end: null,
    cancel_at_period_end: false,
    pending_plan_id: null,
    pending_change_at: null,
    stripe_schedule_id: null,
    managed_by: null,
    assigned_by: null,
    assigned_at: null,
    ...extra,
  }
}

async function assignUserPlan(userId, input = {}, deps = {}) {
  const uid = await (deps.loadUser || loadUser)(userId)
  const actorUid = requireActor(input.actorUid)
  const mode = input.mode === 'stripe' || input.mode === 'manual' ? input.mode : null
  if (!mode) {
    throw new AdminSubscriptionError(400, 'Choose whether to bill through Stripe or assign without charging.')
  }

  const planId = typeof input.planId === 'string' ? input.planId.trim() : ''
  if (planId !== 'free' && !isPackageId(planId)) throw new AdminSubscriptionError(400, 'Unknown package.')

  const now = deps.now ? new Date(deps.now) : new Date()
  if (Number.isNaN(now.getTime())) throw new AdminSubscriptionError(400, 'Enter a valid end date.')
  const getPlanFn = deps.getPlan || getPlan
  const getSubscriptionFn = deps.getSubscription || getSubscription
  const upsert = deps.upsertSubscription || upsertSubscription
  const record = deps.recordActivity || recordAdminBilling
  const plan = planId === 'free'
    ? { id: 'free', name: 'Free', hidden: false, stripePriceId: null }
    : await getPlanFn(planId)
  if (!plan) throw new AdminSubscriptionError(400, 'Unknown package.')

  const row = await getSubscriptionFn(uid)

  if (mode === 'stripe') {
    if (planId === 'free') {
      throw new AdminSubscriptionError(400, 'Cancel the subscription to move this user to Free.')
    }
    if (!plan.stripePriceId) {
      throw new AdminSubscriptionError(400, 'This package has no Stripe price. Assign it without charging instead.')
    }
    if (!row?.stripe_subscription_id || !row.stripe_customer_id) {
      throw new AdminSubscriptionError(400, 'This user has no billed subscription to change.')
    }
    if (row.plan_id === planId && row.managed_by !== 'admin') {
      throw new AdminSubscriptionError(400, 'This user is already on that package.')
    }

    const stripe = stripeClient(deps)
    let subscription
    try {
      subscription = await stripe.subscriptions.retrieve(row.stripe_subscription_id, {
        expand: ['items.data.price'],
      })
      await releaseSchedule(stripe, subscription)
    } catch (error) {
      if (error instanceof AdminSubscriptionError) throw error
      throw new AdminSubscriptionError(502, "Couldn't read the Stripe subscription.")
    }
    const item = subscription.items?.data?.[0]
    if (!item?.id) throw new AdminSubscriptionError(502, "Couldn't read the Stripe subscription.")
    try {
      await stripe.subscriptions.update(subscription.id, {
        items: [{ id: item.id, price: plan.stripePriceId }],
        proration_behavior: 'always_invoice',
        payment_behavior: 'error_if_incomplete',
        cancel_at_period_end: false,
        metadata: { user_id: uid, plan_id: planId, assigned_by: actorUid },
      })
    } catch (error) {
      if (error instanceof AdminSubscriptionError) throw error
      const declined = error instanceof Error && /card|payment|declin/i.test(error.message)
      throw new AdminSubscriptionError(
        declined ? 402 : 502,
        declined ? "The customer's card couldn't be charged." : "Couldn't change this subscription in Stripe.",
      )
    }

    const sync = deps.syncCustomer || syncCustomer
    await sync(row.stripe_customer_id, uid)
    await upsert(uid, { managed_by: null, assigned_by: null, assigned_at: null })
    await record(uid, planId, 'stripe')
    return { userId: uid, planId, mode }
  }

  const endsAt = parseEndsAt(input.endsAt, now)
  if (row?.stripe_subscription_id) {
    await cancelStripeSubscription(stripeClient(deps), row.stripe_subscription_id)
  }

  if (planId === 'free') {
    await upsert(uid, clearedGrant())
    await record(uid, 'free', 'manual')
    return { userId: uid, planId: 'free', mode, endsAt: null }
  }

  await upsert(uid, {
    stripe_subscription_id: null,
    plan_id: planId,
    status: 'active',
    current_period_start: null,
    current_period_end: endsAt,
    cancel_at_period_end: !!endsAt,
    pending_plan_id: null,
    pending_change_at: null,
    stripe_schedule_id: null,
    managed_by: 'admin',
    assigned_by: actorUid,
    assigned_at: now.toISOString(),
  })
  await record(uid, planId, 'manual')
  return { userId: uid, planId, mode, endsAt }
}

async function cancelUserSubscription(userId, input = {}, deps = {}) {
  const uid = await (deps.loadUser || loadUser)(userId)
  requireActor(input.actorUid)
  const when = input.when === 'now' || input.when === 'period_end' ? input.when : null
  if (!when) {
    throw new AdminSubscriptionError(400, 'Choose whether to cancel now or at the end of the period.')
  }

  const getSubscriptionFn = deps.getSubscription || getSubscription
  const upsert = deps.upsertSubscription || upsertSubscription
  const record = deps.recordActivity || recordAdminBilling
  const row = await getSubscriptionFn(uid)
  const paid = !!(
    row
    && row.plan_id
    && row.plan_id !== 'free'
    && PAID_STATUSES.has(row.status)
  )
  if (!paid && !row?.stripe_subscription_id) {
    throw new AdminSubscriptionError(400, 'This user does not have a subscription to cancel.')
  }

  if (when === 'now') {
    if (row?.stripe_subscription_id) {
      await cancelStripeSubscription(stripeClient(deps), row.stripe_subscription_id)
    }
    await upsert(uid, clearedGrant())
    await record(uid, 'free', 'cancel_now')
    return { userId: uid, planId: 'free', when }
  }

  if (row?.stripe_subscription_id && row.stripe_customer_id) {
    const stripe = stripeClient(deps)
    let subscription
    try {
      subscription = await stripe.subscriptions.retrieve(row.stripe_subscription_id)
      await releaseSchedule(stripe, subscription)
    } catch (error) {
      if (error instanceof AdminSubscriptionError) throw error
      throw new AdminSubscriptionError(502, "Couldn't read the Stripe subscription.")
    }
    try {
      await stripe.subscriptions.update(subscription.id, { cancel_at_period_end: true })
    } catch (error) {
      if (error instanceof AdminSubscriptionError) throw error
      throw new AdminSubscriptionError(502, "Couldn't cancel this subscription in Stripe.")
    }
    const sync = deps.syncCustomer || syncCustomer
    await sync(row.stripe_customer_id, uid)
    await record(uid, row.plan_id || 'free', 'cancel_period_end')
    return { userId: uid, planId: row.plan_id, when }
  }

  if (row?.managed_by === 'admin') {
    if (!row.current_period_end) {
      throw new AdminSubscriptionError(
        400,
        'This assignment has no end date. Cancel it immediately, or set an end date first.',
      )
    }
    await upsert(uid, {
      cancel_at_period_end: true,
      pending_plan_id: null,
      pending_change_at: null,
    })
    await record(uid, row.plan_id, 'cancel_period_end')
    return { userId: uid, planId: row.plan_id, when }
  }

  throw new AdminSubscriptionError(400, 'Cancel this subscription immediately.')
}

module.exports = {
  AdminSubscriptionError,
  parseEndsAt,
  assignUserPlan,
  cancelUserSubscription,
}
