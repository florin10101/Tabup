const test = require('node:test');
const assert = require('node:assert/strict');
const { requireAdmin } = require('../middleware/auth');

function mockResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

test('requireAdmin returns 401 when authentication has not run', () => {
  const response = mockResponse();
  let nextCalled = false;

  requireAdmin({}, response, () => { nextCalled = true; });

  assert.equal(response.statusCode, 401);
  assert.deepEqual(response.body, { error: 'Unauthorized' });
  assert.equal(nextCalled, false);
});

test('requireAdmin returns 403 for an authenticated non-admin', () => {
  const response = mockResponse();
  let nextCalled = false;

  requireAdmin({ user: { uid: 'user-1' } }, response, () => { nextCalled = true; });

  assert.equal(response.statusCode, 403);
  assert.deepEqual(response.body, { error: 'Administrator access required' });
  assert.equal(nextCalled, false);
});

test('requireAdmin allows the exact ADMIN custom claim', () => {
  const response = mockResponse();
  let nextCalled = false;

  requireAdmin(
    { user: { uid: 'admin-1', role: 'ADMIN' } },
    response,
    () => { nextCalled = true; }
  );

  assert.equal(response.statusCode, 200);
  assert.equal(response.body, null);
  assert.equal(nextCalled, true);
});
