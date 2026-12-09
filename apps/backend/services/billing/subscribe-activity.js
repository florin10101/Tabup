const { ACTIVITY_ACTIONS, ACTIVITY_OUTCOMES, ACTIVITY_SOURCES } = require('../activity-log')

const LIVE_STATUSES = new Set(['active', 'trialing', 'past_due'])

function packageSubscribeDetails(previous, planId, subscriptionId) {
  if (!planId || planId === 'free' || !subscriptionId) return null
  const alreadyOnPlan = previous
    && previous.plan_id === planId
    && previous.stripe_subscription_id
    && LIVE_STATUSES.has(previous.status)
  if (alreadyOnPlan) return null

  const eventId = `pkgsub-${subscriptionId}-${planId}`.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 1500)
  return {
    action: ACTIVITY_ACTIONS.PACKAGE_SUBSCRIBE,
    outcome: ACTIVITY_OUTCOMES.SUCCESS,
    source: ACTIVITY_SOURCES.WEB,
    resourceId: planId,
    providerRef: subscriptionId,
    eventId,
  }
}

module.exports = { packageSubscribeDetails }
