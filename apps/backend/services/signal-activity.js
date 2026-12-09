const {
  ACTIVITY_ACTIONS,
  ACTIVITY_SOURCES,
  recordActivitySafely,
} = require('./activity-log');

function signalAction(operation, status) {
  if (operation === 'create') return ACTIVITY_ACTIONS.SIGNAL_CREATE;
  if (operation === 'delete') return ACTIVITY_ACTIONS.SIGNAL_DELETE;
  if (operation === 'update') {
    if (status === 'paused') return ACTIVITY_ACTIONS.SIGNAL_PAUSE;
    if (status === 'active') return ACTIVITY_ACTIONS.SIGNAL_RESUME;
    return ACTIVITY_ACTIONS.SIGNAL_UPDATE;
  }
  throw new Error('Unknown signal operation');
}

function signalActivityDetails({ operation, status, outcome, source = ACTIVITY_SOURCES.APP, monitorId, errorCode, httpStatus }) {
  const safeMonitorId = typeof monitorId === 'string' && /^[A-Za-z0-9_-]{1,1500}$/.test(monitorId)
    ? monitorId : undefined;
  return {
    action: signalAction(operation, status),
    outcome,
    source,
    resourceId: safeMonitorId,
    errorCode,
    httpStatus,
  };
}

async function recordSignalActivity(userId, details) {
  await recordActivitySafely(userId, signalActivityDetails(details));
}

module.exports = { signalAction, signalActivityDetails, recordSignalActivity };
