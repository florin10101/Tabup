const { ACTIVITY_ACTIONS, ACTIVITY_OUTCOMES, ACTIVITY_SOURCES } = require('./activity-log');

function loginActivityDetails(user, body, nowSeconds = Math.floor(Date.now() / 1000)) {
  const source = body?.source;
  const provider = user?.firebase?.sign_in_provider;
  const authMethod = provider === 'google.com' ? 'google' : provider === 'password' ? 'password' : null;
  const authTime = user?.auth_time;

  if (![ACTIVITY_SOURCES.WEB, ACTIVITY_SOURCES.MOBILE, ACTIVITY_SOURCES.ADMIN].includes(source)) {
    const error = new Error('Invalid login source');
    error.status = 400;
    throw error;
  }
  if (!authMethod) {
    const error = new Error('Unsupported sign-in provider');
    error.status = 400;
    throw error;
  }
  if (source === ACTIVITY_SOURCES.ADMIN && user.role !== 'ADMIN') {
    const error = new Error('Administrator access required');
    error.status = 403;
    throw error;
  }
  if (!Number.isInteger(authTime) || authTime < nowSeconds - 600 || authTime > nowSeconds + 60) {
    const error = new Error('Login session is no longer recent');
    error.status = 400;
    throw error;
  }

  return {
    action: ACTIVITY_ACTIONS.AUTH_LOGIN,
    outcome: ACTIVITY_OUTCOMES.SUCCESS,
    source,
    authMethod,
    eventId: `login-${authTime}-${source}-${authMethod}`,
  };
}

module.exports = { loginActivityDetails };
