const express = require('express')
const { requireAuth } = require('../middleware/auth')
const { getPlan, getPlans, invalidatePlansCache, toPublicPlans } = require('../services/billing/catalog')
const { getSubscription } = require('../services/billing/store')
const { getBillingSummary, getEntitlements } = require('../services/billing/entitlements')
const { comparePlans, isPackageId } = require('../services/billing/plans')
const { getActivePromoById, findActivePromoByCode } = require('../services/billing/coupons')
const { ensureStripeCustomer, syncCustomer } = require('../services/billing/sync')
const { getStripe } = require('../services/stripe')
const {
  PaymentMethodError,
  listCards,
  createCardSetup,
  replaceCard,
  removeCard,
} = require('../services/billing/payment-methods')

const router = express.Router()
const FALLBACK_REFRESH_MS = 60_000

async function releaseSchedule(stripe, subscription) {
  if (!subscription.schedule) return
  const id = typeof subscription.schedule === 'string' ? subscription.schedule : subscription.schedule.id
  await stripe.subscriptionSchedules.release(id)
}

async function refreshFromStripeIfNeeded(userId) {
  if (process.env.STRIPE_WEBHOOK_SECRET) return
  try {
    const row = await getSubscription(userId)
    if (!row?.stripe_customer_id) return
    if (Date.now() - new Date(row.updated_at).getTime() < FALLBACK_REFRESH_MS) return
    await syncCustomer(row.stripe_customer_id, userId)
  } catch (error) {
    console.error('[billing] summary refresh from Stripe failed:', error)
  }
}

router.get('/plans', async (_req, res) => {
  const plans = await toPublicPlans(await getPlans())
  res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300')
  res.json({ plans })
})

router.get('/summary', requireAuth, async (req, res) => {
  await refreshFromStripeIfNeeded(req.user.uid)
  const summary = await getBillingSummary(req.user.uid)
  res.set('Cache-Control', 'no-store')
  res.json(summary)
})

router.post('/checkout', requireAuth, async (req, res) => {
  const { planId } = req.body || {}
  if (!isPackageId(planId) || planId === 'free') {
    return res.status(400).json({ error: 'Choose a paid plan.' })
  }

  const entitlements = await getEntitlements(req.user.uid)
  if (entitlements.planId !== 'free' && entitlements.subscription?.stripe_subscription_id) {
    return res.status(409).json({ error: 'You already have a paid plan. Use change plan instead.' })
  }

  const plan = await getPlan(planId)
  if (!plan || plan.hidden) return res.status(400).json({ error: 'Unknown plan.' })
  if (!plan.stripePriceId) {
    return res.status(503).json({ error: "This plan isn't available right now." })
  }

  try {
    const customerId = await ensureStripeCustomer(req.user.uid, req.user.email || null)
    let stripePromoCodeId = null
    if (plan.stripePromoCodeId || plan.promoCode) {
      const promo = plan.stripePromoCodeId
        ? await getActivePromoById(plan.stripePromoCodeId)
        : await findActivePromoByCode(plan.promoCode)
      stripePromoCodeId = promo?.id || null
    }

    const sessionParams = {
      ui_mode: 'embedded_page',
      mode: 'subscription',
      customer: customerId,
      line_items: [{ price: plan.stripePriceId, quantity: 1 }],
      payment_method_collection: 'if_required',
      redirect_on_completion: 'never',
      metadata: { user_id: req.user.uid, plan_id: planId },
      subscription_data: { metadata: { user_id: req.user.uid } },
    }
    if (stripePromoCodeId) {
      sessionParams.discounts = [{ promotion_code: stripePromoCodeId }]
    } else {
      sessionParams.allow_promotion_codes = true
    }

    const session = await getStripe().checkout.sessions.create(
      sessionParams,
      { idempotencyKey: `tabup-checkout-${req.user.uid}-${planId}-${Math.floor(Date.now() / 60000)}` },
    )
    return res.json({ clientSecret: session.client_secret })
  } catch (error) {
    console.error('[billing] checkout session failed:', error)
    return res.status(500).json({ error: "Couldn't start checkout. Please try again." })
  }
})

router.put('/checkout', requireAuth, async (req, res) => {
  try {
    const customerId = await ensureStripeCustomer(req.user.uid, req.user.email || null)
    await syncCustomer(customerId, req.user.uid)
    return res.json({ ok: true })
  } catch (error) {
    console.error('[billing] checkout sync failed:', error)
    return res.status(500).json({ error: "Couldn't confirm your plan. Please try again." })
  }
})

function sendPaymentMethodError(res, error, fallback) {
  if (error instanceof PaymentMethodError) return res.status(error.status).json({ error: error.message })
  console.error(fallback, error)
  return res.status(500).json({ error: "Couldn't update your card. Please try again." })
}

router.get('/payment-method', requireAuth, async (req, res) => {
  try {
    const row = await getSubscription(req.user.uid)
    if (!row?.stripe_customer_id) return res.json({ methods: [] })
    return res.json({ methods: await listCards(row.stripe_customer_id) })
  } catch (error) {
    return sendPaymentMethodError(res, error, '[billing] list cards failed:')
  }
})

router.post('/payment-method/setup', requireAuth, async (req, res) => {
  try {
    const clientSecret = await createCardSetup(req.user.uid, req.user.email || null)
    return res.json({ clientSecret })
  } catch (error) {
    return sendPaymentMethodError(res, error, '[billing] card setup failed:')
  }
})

router.put('/payment-method', requireAuth, async (req, res) => {
  try {
    const methods = await replaceCard(req.user.uid, req.body?.paymentMethodId)
    return res.json({ methods })
  } catch (error) {
    return sendPaymentMethodError(res, error, '[billing] replace card failed:')
  }
})

router.delete('/payment-method/:id', requireAuth, async (req, res) => {
  try {
    const methods = await removeCard(req.user.uid, req.params.id)
    return res.json({ methods })
  } catch (error) {
    return sendPaymentMethodError(res, error, '[billing] remove card failed:')
  }
})

router.post('/portal', requireAuth, async (req, res) => {
  const row = await getSubscription(req.user.uid)
  if (!row?.stripe_customer_id) {
    return res.status(400).json({ error: 'No billing profile yet.' })
  }

  try {
    const origin = req.headers.origin || `${req.protocol}://${req.get('host')}`
    const session = await getStripe().billingPortal.sessions.create({
      customer: row.stripe_customer_id,
      return_url: origin,
    })
    return res.json({ url: session.url })
  } catch (error) {
    console.error('[billing] portal session failed:', error)
    return res.status(500).json({ error: "Couldn't open billing management. Please try again." })
  }
})

router.post('/change-plan', requireAuth, async (req, res) => {
  const action = req.body?.action || 'change'
  const stripe = getStripe()
  const row = await getSubscription(req.user.uid)
  if (!row?.stripe_subscription_id || !row.stripe_customer_id) {
    return res.status(400).json({ error: "You don't have a paid plan to change." })
  }

  try {
    const subscription = await stripe.subscriptions.retrieve(row.stripe_subscription_id, {
      expand: ['items.data.price'],
    })
    const item = subscription.items.data[0]
    const currentPlanId = row.plan_id

    if (action === 'undo') {
      await releaseSchedule(stripe, subscription)
      if (subscription.cancel_at_period_end || subscription.cancel_at) {
        await stripe.subscriptions.update(subscription.id, { cancel_at_period_end: false })
      }
      await syncCustomer(row.stripe_customer_id, req.user.uid)
      return res.json(await getBillingSummary(req.user.uid))
    }

    if (!isPackageId(req.body?.planId)) return res.status(400).json({ error: 'Unknown plan.' })
    const targetId = req.body.planId

    if (targetId === currentPlanId) {
      return res.status(400).json({ error: "You're already on this plan." })
    }

    if (targetId === 'free') {
      if (action === 'preview') return res.json({ amountDueCents: 0 })
      await releaseSchedule(stripe, subscription)
      await stripe.subscriptions.update(subscription.id, { cancel_at_period_end: true })
      await syncCustomer(row.stripe_customer_id, req.user.uid)
      return res.json(await getBillingSummary(req.user.uid))
    }

    const target = await getPlan(targetId)
    if (!target || target.hidden) return res.status(400).json({ error: 'Unknown plan.' })
    if (!target.stripePriceId) {
      return res.status(503).json({ error: "This plan isn't available right now." })
    }

    const order = (await getPlans({ includeHidden: true }))
      .filter((plan) => !plan.hidden || plan.id === currentPlanId)
      .map((plan) => plan.id)
    const isUpgrade = comparePlans(targetId, currentPlanId, order) > 0

    if (action === 'preview') {
      if (!isUpgrade) return res.json({ amountDueCents: 0 })
      const preview = await stripe.invoices.createPreview({
        customer: row.stripe_customer_id,
        subscription: subscription.id,
        subscription_details: {
          items: [{ id: item.id, price: target.stripePriceId }],
          proration_behavior: 'always_invoice',
        },
      })
      return res.json({ amountDueCents: Math.max(preview.amount_due, 0) })
    }

    if (isUpgrade) {
      await releaseSchedule(stripe, subscription)
      await stripe.subscriptions.update(subscription.id, {
        items: [{ id: item.id, price: target.stripePriceId }],
        proration_behavior: 'always_invoice',
        payment_behavior: 'error_if_incomplete',
        cancel_at_period_end: false,
      })
    } else {
      if (subscription.cancel_at_period_end || subscription.cancel_at) {
        await stripe.subscriptions.update(subscription.id, { cancel_at_period_end: false })
      }
      const schedule = subscription.schedule
        ? await stripe.subscriptionSchedules.retrieve(
            typeof subscription.schedule === 'string' ? subscription.schedule : subscription.schedule.id,
          )
        : await stripe.subscriptionSchedules.create({ from_subscription: subscription.id })

      const current = schedule.phases[0]
      await stripe.subscriptionSchedules.update(schedule.id, {
        end_behavior: 'release',
        phases: [
          {
            items: [{ price: item.price.id, quantity: 1 }],
            start_date: current.start_date,
            end_date: current.end_date,
          },
          {
            items: [{ price: target.stripePriceId, quantity: 1 }],
            duration: { interval: 'month', interval_count: 1 },
          },
        ],
      })
    }

    await syncCustomer(row.stripe_customer_id, req.user.uid)
    return res.json(await getBillingSummary(req.user.uid))
  } catch (error) {
    console.error('[billing] change-plan failed:', error)
    const message =
      error instanceof Error && /card|payment|declin/i.test(error.message)
        ? "Your card couldn't be charged. Update your payment method and try again."
        : "We couldn't change your plan. Please try again."
    return res.status(400).json({ error: message })
  }
})

function customerIdOf(object) {
  const customer = object?.customer
  if (!customer) return null
  return typeof customer === 'string' ? customer : customer.id
}

async function handleStripeEvent(event) {
  switch (event.type) {
    case 'product.updated':
    case 'price.updated':
    case 'price.created':
      invalidatePlansCache()
      break
    case 'checkout.session.completed':
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
    case 'subscription_schedule.created':
    case 'subscription_schedule.updated':
    case 'subscription_schedule.released':
    case 'subscription_schedule.canceled':
    case 'subscription_schedule.completed':
    case 'invoice.paid':
    case 'invoice.payment_failed': {
      const object = event.data.object
      const customerId = customerIdOf(object)
      if (customerId) await syncCustomer(customerId, object.metadata?.user_id ?? null)
      break
    }
    default:
      break
  }
}

module.exports = router
module.exports.handleStripeEvent = handleStripeEvent
