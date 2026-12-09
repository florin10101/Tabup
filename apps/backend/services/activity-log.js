const ACTIVITY_ACTIONS = Object.freeze({
  AUTH_LOGIN: 'auth.login',
  RECEIPT_CREATE_MANUAL: 'receipt.create.manual',
  RECEIPT_UPLOAD: 'receipt.upload',
  RECEIPT_PROCESS: 'receipt.process',
  SMS_MESSAGE: 'sms.message',
  EMAIL_TEXT: 'email.text',
  SIGNAL_CREATE: 'signal.create',
  SIGNAL_UPDATE: 'signal.update',
  SIGNAL_PAUSE: 'signal.pause',
  SIGNAL_RESUME: 'signal.resume',
  SIGNAL_DELETE: 'signal.delete',
  ASSISTANT_CHAT: 'assistant.chat',
  PACKAGE_SUBSCRIBE: 'billing.package.subscribe',
  BILLING_ADMIN_UPDATE: 'billing.admin.update',
});

const ACTIVITY_OUTCOMES = Object.freeze({
  ACCEPTED: 'accepted',
  SUCCESS: 'success',
  FAILED: 'failed',
  IGNORED: 'ignored',
  DUPLICATE: 'duplicate',
});

const ACTIVITY_SOURCES = Object.freeze({
  APP: 'app',
  EMAIL: 'email',
  SMS: 'sms',
  WEB: 'web',
  MOBILE: 'mobile',
  ADMIN: 'admin',
});

function buildActivityEvent(userId, { action, outcome, source = ACTIVITY_SOURCES.APP, resourceId, providerRef, errorCode, httpStatus, authMethod }, now = new Date()) {
  if (typeof userId !== 'string' || !userId.trim()) throw new Error('Activity event requires a user ID');
  if (!Object.values(ACTIVITY_ACTIONS).includes(action)) throw new Error('Unknown activity action');
  if (!Object.values(ACTIVITY_OUTCOMES).includes(outcome)) throw new Error('Unknown activity outcome');
  if (!Object.values(ACTIVITY_SOURCES).includes(source)) throw new Error('Unknown activity source');
  if (authMethod && !['password', 'google'].includes(authMethod)) throw new Error('Unknown sign-in method');

  const event = {
    user_id: userId,
    action,
    outcome,
    source,
    occurred_at: now.toISOString(),
  };
  if (resourceId) event.resource_id = resourceId;
  if (providerRef) event.provider_ref = String(providerRef).slice(0, 200);
  if (authMethod) event.auth_method = authMethod;
  if (errorCode) event.error_code = errorCode;
  if (Number.isInteger(httpStatus) && httpStatus >= 400 && httpStatus <= 599) {
    event.http_status = httpStatus;
  }
  return event;
}

async function writeActivityEvent(userId, details, firestore = require('../config/firebase').db) {
  const event = buildActivityEvent(userId, details);
  const eventsRef = firestore.collection('user_activity').doc(userId).collection('events');
  if (details.eventId) {
    if (!/^[A-Za-z0-9_-]{1,1500}$/.test(details.eventId)) throw new Error('Invalid activity event ID');
    try {
      await eventsRef.doc(details.eventId).create(event);
    } catch (error) {
      if (error.code !== 6 && error.code !== 'already-exists') throw error;
    }
  } else {
    await eventsRef.add(event);
  }
  return event;
}

async function recordActivitySafely(userId, details) {
  try {
    await writeActivityEvent(userId, details);
  } catch (error) {
    // An activity-log outage must never change the outcome of the user's action.
    console.error('[activity-log] Failed to record event:', error);
  }
}

module.exports = {
  ACTIVITY_ACTIONS,
  ACTIVITY_OUTCOMES,
  ACTIVITY_SOURCES,
  buildActivityEvent,
  writeActivityEvent,
  recordActivitySafely,
};
