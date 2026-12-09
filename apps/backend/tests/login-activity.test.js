const test = require('node:test');
const assert = require('node:assert/strict');
const { loginActivityDetails } = require('../services/login-activity');
const { buildActivityEvent } = require('../services/activity-log');

const NOW = 1_800_000_000;

function decodedToken(overrides = {}) {
  return {
    uid: 'user-1',
    auth_time: NOW - 15,
    firebase: { sign_in_provider: 'password' },
    ...overrides,
  };
}

test('records a recent password sign-in under the verified user', () => {
  const details = loginActivityDetails(decodedToken(), { source: 'web' }, NOW);
  assert.deepEqual(details, {
    action: 'auth.login',
    outcome: 'success',
    source: 'web',
    authMethod: 'password',
    eventId: `login-${NOW - 15}-web-password`,
  });
  assert.equal(buildActivityEvent('user-1', details).auth_method, 'password');
});

test('recognizes Google and allows an authorized admin sign-in', () => {
  const user = decodedToken({
    role: 'ADMIN',
    firebase: { sign_in_provider: 'google.com' },
  });
  const details = loginActivityDetails(user, { source: 'admin' }, NOW);
  assert.equal(details.authMethod, 'google');
  assert.equal(details.source, 'admin');
});

test('rejects invalid source, stale sessions, and false admin claims', () => {
  assert.throws(() => loginActivityDetails(decodedToken(), { source: 'sms' }, NOW), /Invalid login source/);
  assert.throws(() => loginActivityDetails(decodedToken(), { source: 'admin' }, NOW), /Administrator access required/);
  assert.throws(() => loginActivityDetails(decodedToken({ auth_time: NOW - 601 }), { source: 'mobile' }, NOW), /no longer recent/);
  assert.throws(() => loginActivityDetails(decodedToken({ firebase: { sign_in_provider: 'anonymous' } }), { source: 'web' }, NOW), /Unsupported/);
});
