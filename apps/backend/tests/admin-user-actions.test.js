const test = require('node:test');
const assert = require('node:assert/strict');
const { setUserDisabled } = require('../services/admin-user-actions');

test('deactivates another user through Firebase Auth', async () => {
  const calls = [];
  const auth = { updateUser: async (...args) => {
    calls.push(args);
    return { uid: args[0], disabled: args[1].disabled };
  } };
  const user = await setUserDisabled(auth, 'admin-1', 'user-1', true);
  assert.deepEqual(calls, [['user-1', { disabled: true }]]);
  assert.equal(user.disabled, true);
});

test('reactivates a user', async () => {
  const auth = { updateUser: async (_uid, values) => ({ disabled: values.disabled }) };
  assert.equal((await setUserDisabled(auth, 'admin-1', 'user-1', false)).disabled, false);
});

test('prevents an admin from deactivating their own account', async () => {
  const auth = { updateUser: () => assert.fail('Firebase must not be called') };
  await assert.rejects(
    setUserDisabled(auth, 'admin-1', 'admin-1', true),
    { status: 403, message: 'You cannot deactivate your own administrator account' }
  );
});

test('requires an explicit boolean status', async () => {
  const auth = { updateUser: () => assert.fail('Firebase must not be called') };
  await assert.rejects(setUserDisabled(auth, 'admin-1', 'user-1', 'false'), { status: 400 });
});
