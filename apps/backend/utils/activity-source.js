const { ACTIVITY_SOURCES } = require('../services/activity-log');

function activitySourceFromRequest(req) {
  const client = req.headers?.['x-receiptly-client'];
  if (client === 'web') return ACTIVITY_SOURCES.WEB;
  if (client === 'mobile') return ACTIVITY_SOURCES.MOBILE;
  return ACTIVITY_SOURCES.APP;
}

module.exports = { activitySourceFromRequest };
