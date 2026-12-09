const { getStripe } = require('../stripe')
const { getSubscription } = require('./store')
const { ensureStripeCustomer } = require('./sync')

class PaymentMethodError extends Error {
  constructor(status, message) {
    super(message)
    this.name = 'PaymentMethodError'
    this.status = status
  }
}

function toPublicCard(paymentMethod, defaultId) {
  const card = paymentMethod.card || {}
  return {
    id: paymentMethod.id,
    brand: card.brand || 'card',
    last4: card.last4 || '',
    expMonth: card.exp_month || null,
    expYear: card.exp_year || null,
    isDefault: paymentMethod.id === defaultId,
  }
}

function defaultPaymentMethodId(customer) {
  const ref = customer.invoice_settings?.default_payment_method
  if (!ref) return null
  return typeof ref === 'string' ? ref : ref.id
}

async function requireCustomer(userId, email) {
  const row = await getSubscription(userId)
  if (row?.stripe_customer_id) return row
  if (!email) throw new PaymentMethodError(400, 'No billing profile yet.')
  const customerId = await ensureStripeCustomer(userId, email)
  return getSubscription(userId).then((next) => next || { stripe_customer_id: customerId, stripe_subscription_id: null })
}

async function listCards(customerId) {
  const stripe = getStripe()
  const customer = await stripe.customers.retrieve(customerId)
  if (customer.deleted) return []
  const defaultId = defaultPaymentMethodId(customer)
  const list = await stripe.paymentMethods.list({ customer: customerId, type: 'card', limit: 10 })
  return list.data.map((paymentMethod) => toPublicCard(paymentMethod, defaultId))
}

async function ownPaymentMethod(stripe, customerId, paymentMethodId) {
  if (typeof paymentMethodId !== 'string' || !/^pm_[A-Za-z0-9]+$/.test(paymentMethodId)) {
    throw new PaymentMethodError(400, 'Unknown card.')
  }
  let paymentMethod
  try {
    paymentMethod = await stripe.paymentMethods.retrieve(paymentMethodId)
  } catch (error) {
    if (error.code === 'resource_missing') throw new PaymentMethodError(404, 'Unknown card.')
    throw error
  }
  const owner = typeof paymentMethod.customer === 'string' ? paymentMethod.customer : paymentMethod.customer?.id
  if (owner !== customerId) throw new PaymentMethodError(404, 'Unknown card.')
  return paymentMethod
}

async function setDefaultCard(stripe, row, paymentMethodId) {
  await stripe.customers.update(row.stripe_customer_id, {
    invoice_settings: { default_payment_method: paymentMethodId },
  })
  if (!row.stripe_subscription_id) return
  try {
    await stripe.subscriptions.update(row.stripe_subscription_id, {
      default_payment_method: paymentMethodId,
    })
  } catch (error) {
    if (error.code !== 'resource_missing') throw error
  }
}

async function createCardSetup(userId, email) {
  const row = await requireCustomer(userId, email)
  const setup = await getStripe().setupIntents.create({
    customer: row.stripe_customer_id,
    usage: 'off_session',
    metadata: { user_id: userId },
  })
  return setup.client_secret
}

async function replaceCard(userId, paymentMethodId) {
  const row = await getSubscription(userId)
  if (!row?.stripe_customer_id) throw new PaymentMethodError(400, 'No billing profile yet.')
  const stripe = getStripe()
  await ownPaymentMethod(stripe, row.stripe_customer_id, paymentMethodId)
  await setDefaultCard(stripe, row, paymentMethodId)
  const list = await stripe.paymentMethods.list({ customer: row.stripe_customer_id, type: 'card', limit: 10 })
  await Promise.all(list.data.filter((paymentMethod) => paymentMethod.id !== paymentMethodId).map((paymentMethod) => (
    stripe.paymentMethods.detach(paymentMethod.id).catch((error) => {
      console.error('[billing] failed to detach the previous card:', error)
    })
  )))
  return listCards(row.stripe_customer_id)
}

async function removeCard(userId, paymentMethodId) {
  const row = await getSubscription(userId)
  if (!row?.stripe_customer_id) throw new PaymentMethodError(400, 'No billing profile yet.')
  const stripe = getStripe()
  await ownPaymentMethod(stripe, row.stripe_customer_id, paymentMethodId)
  await stripe.paymentMethods.detach(paymentMethodId)
  const remaining = await listCards(row.stripe_customer_id)
  if (remaining[0] && !remaining.some((card) => card.isDefault)) {
    await setDefaultCard(stripe, row, remaining[0].id)
    remaining[0].isDefault = true
  }
  return remaining
}

module.exports = {
  PaymentMethodError,
  toPublicCard,
  listCards,
  createCardSetup,
  replaceCard,
  removeCard,
}
