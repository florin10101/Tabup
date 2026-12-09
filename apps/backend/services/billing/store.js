const { db } = require('../../config/firebase')

const SUBSCRIPTIONS = 'subscriptions'
const USAGE = 'usage_counters'
const MONITORS = 'monitors'
const METERED_KINDS = [
  'ai_scan',
  'assistant_input_token',
  'assistant_output_token',
  'signal_creation',
  'semantic_search',
]

function emptyCounts() {
  return {
    ai_scan: 0,
    assistant_input_token: 0,
    assistant_output_token: 0,
    signal_creation: 0,
    semantic_search: 0,
  }
}

function usageDocId(userId, kind, periodStart) {
  const period = String(periodStart).replace(/[:.]/g, '-')
  return `${userId}__${kind}__${period}`
}

function toIso(value) {
  if (!value) return value ?? null
  if (typeof value === 'string') return value
  if (typeof value.toDate === 'function') return value.toDate().toISOString()
  if (value instanceof Date) return value.toISOString()
  return String(value)
}

function subscriptionFromDoc(doc) {
  if (!doc.exists) return null
  const data = doc.data() || {}
  return {
    user_id: doc.id,
    stripe_customer_id: data.stripe_customer_id ?? null,
    stripe_subscription_id: data.stripe_subscription_id ?? null,
    plan_id: data.plan_id ?? 'free',
    status: data.status ?? 'active',
    current_period_start: toIso(data.current_period_start),
    current_period_end: toIso(data.current_period_end),
    cancel_at_period_end: !!data.cancel_at_period_end,
    pending_plan_id: data.pending_plan_id ?? null,
    pending_change_at: toIso(data.pending_change_at),
    stripe_schedule_id: data.stripe_schedule_id ?? null,
    managed_by: data.managed_by === 'admin' ? 'admin' : null,
    assigned_by: data.assigned_by ?? null,
    assigned_at: toIso(data.assigned_at),
    updated_at: toIso(data.updated_at) ?? new Date(0).toISOString(),
  }
}

async function getSubscription(userId) {
  const doc = await db.collection(SUBSCRIPTIONS).doc(userId).get()
  return subscriptionFromDoc(doc)
}

async function findSubscriptionByCustomer(customerId) {
  const snap = await db.collection(SUBSCRIPTIONS).where('stripe_customer_id', '==', customerId).limit(1).get()
  if (snap.empty) return null
  return subscriptionFromDoc(snap.docs[0])
}

async function upsertSubscription(userId, patch) {
  const ref = db.collection(SUBSCRIPTIONS).doc(userId)
  await ref.set(
    { user_id: userId, ...patch, updated_at: new Date().toISOString() },
    { merge: true },
  )
  const doc = await ref.get()
  return subscriptionFromDoc(doc)
}

async function consumeUsageRow(userId, kind, periodStart, limit, amount = 1) {
  const increment = Math.max(0, Math.trunc(Number(amount) || 0))
  if (increment <= 0) return { allowed: true, used: null }
  const ref = db.collection(USAGE).doc(usageDocId(userId, kind, periodStart))
  try {
    return await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref)
      const count = snap.exists ? Number(snap.data()?.count) || 0 : 0
      if (count >= limit) return { allowed: false, used: count }
      const used = count + increment
      tx.set(
        ref,
        {
          user_id: userId,
          kind,
          period_start: periodStart,
          count: used,
          updated_at: new Date().toISOString(),
        },
        { merge: true },
      )
      return { allowed: true, used }
    })
  } catch (error) {
    console.error('[billing] consume_usage failed', error)
    return null
  }
}

async function readUsageRow(userId, kind, periodStart) {
  const ref = db.collection(USAGE).doc(usageDocId(userId, kind, periodStart))
  try {
    const snap = await ref.get()
    return snap.exists ? Number(snap.data()?.count) || 0 : 0
  } catch (error) {
    console.error('[billing] read_usage failed', error)
    return null
  }
}

async function addUsageRow(userId, kind, periodStart, amount) {
  const increment = Math.max(0, Math.trunc(Number(amount) || 0))
  if (increment <= 0) return { used: null }
  const ref = db.collection(USAGE).doc(usageDocId(userId, kind, periodStart))
  try {
    return await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref)
      const count = snap.exists ? Number(snap.data()?.count) || 0 : 0
      const used = count + increment
      tx.set(
        ref,
        {
          user_id: userId,
          kind,
          period_start: periodStart,
          count: used,
          updated_at: new Date().toISOString(),
        },
        { merge: true },
      )
      return { used }
    })
  } catch (error) {
    console.error('[billing] add_usage failed', error)
    return null
  }
}

async function releaseUsageRow(userId, kind, periodStart, amount = 1) {
  const decrement = Math.max(0, Math.trunc(Number(amount) || 0))
  if (decrement <= 0) return
  const ref = db.collection(USAGE).doc(usageDocId(userId, kind, periodStart))
  try {
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref)
      if (!snap.exists) return
      const count = Number(snap.data()?.count) || 0
      tx.set(ref, { count: Math.max(count - decrement, 0), updated_at: new Date().toISOString() }, { merge: true })
    })
  } catch (error) {
    console.error('[billing] release_usage failed', error)
  }
}

async function readUsageCounts(userId, periodStart) {
  const counts = emptyCounts()
  const snaps = await Promise.all(
    METERED_KINDS.map((kind) => db.collection(USAGE).doc(usageDocId(userId, kind, periodStart)).get()),
  )
  snaps.forEach((snap, index) => {
    if (snap.exists) counts[METERED_KINDS[index]] = Number(snap.data()?.count) || 0
  })
  return counts
}

async function countActiveSignals(userId) {
  try {
    const snap = await db.collection(MONITORS).where('user_id', '==', userId).where('status', '==', 'active').get()
    return snap.size
  } catch (error) {
    console.warn('[billing] active signal count query failed, falling back:', error.message)
    const snap = await db.collection(MONITORS).where('user_id', '==', userId).get()
    let count = 0
    snap.forEach((doc) => {
      if (doc.data()?.status === 'active') count += 1
    })
    return count
  }
}

module.exports = {
  usageDocId,
  getSubscription,
  findSubscriptionByCustomer,
  upsertSubscription,
  consumeUsageRow,
  readUsageRow,
  addUsageRow,
  releaseUsageRow,
  readUsageCounts,
  countActiveSignals,
}
