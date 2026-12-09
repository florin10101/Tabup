const test = require('node:test');
const assert = require('node:assert/strict');
const {
  ACTIVITY_ACTIONS,
  ACTIVITY_OUTCOMES,
  ACTIVITY_SOURCES,
  buildActivityEvent,
  writeActivityEvent,
} = require('../services/activity-log');
const { inboundActivityId } = require('../utils/inbound-activity-id');
const { packageSubscribeDetails } = require('../services/billing/subscribe-activity');

test('builds a minimal user activity event with a server-generated time', () => {
  const event = buildActivityEvent('user-1', {
    action: ACTIVITY_ACTIONS.RECEIPT_CREATE_MANUAL,
    outcome: ACTIVITY_OUTCOMES.FAILED,
    resourceId: 'receipt-1',
    errorCode: 'MANUAL_RECEIPT_CREATE_FAILED',
    httpStatus: 500,
  }, new Date('2026-10-27T06:50:00.000Z'));

  assert.deepEqual(event, {
    user_id: 'user-1',
    action: 'receipt.create.manual',
    outcome: 'failed',
    source: 'app',
    occurred_at: '2026-10-27T06:50:00.000Z',
    resource_id: 'receipt-1',
    error_code: 'MANUAL_RECEIPT_CREATE_FAILED',
    http_status: 500,
  });
});

test('rejects missing users and unknown action or outcome values', () => {
  const valid = { action: ACTIVITY_ACTIONS.ASSISTANT_CHAT, outcome: ACTIVITY_OUTCOMES.SUCCESS };
  assert.throws(() => buildActivityEvent('', valid), /user ID/);
  assert.throws(() => buildActivityEvent('user-1', { ...valid, action: 'custom' }), /action/);
  assert.throws(() => buildActivityEvent('user-1', { ...valid, outcome: 'pending' }), /outcome/);
});

test('distinguishes an accepted upload from completed processing', () => {
  const accepted = buildActivityEvent('user-1', {
    action: ACTIVITY_ACTIONS.RECEIPT_UPLOAD,
    outcome: ACTIVITY_OUTCOMES.ACCEPTED,
    resourceId: 'receipt-1',
  });
  const processed = buildActivityEvent('user-1', {
    action: ACTIVITY_ACTIONS.RECEIPT_PROCESS,
    outcome: ACTIVITY_OUTCOMES.SUCCESS,
    source: ACTIVITY_SOURCES.EMAIL,
    resourceId: 'receipt-1',
  });
  assert.equal(accepted.outcome, 'accepted');
  assert.equal(processed.outcome, 'success');
  assert.equal(processed.source, 'email');
});

test('inbound events use retry-stable IDs without exposing provider IDs in document names', () => {
  const first = inboundActivityId('sms', 'SMprovider-123', 'success');
  assert.equal(first, inboundActivityId('sms', 'SMprovider-123', 'success'));
  assert.notEqual(first, inboundActivityId('sms', 'SMprovider-123', 'failed'));
  assert.notEqual(first, inboundActivityId('sms', 'SMprovider-456', 'success'));
  assert.notEqual(inboundActivityId('email-attachment', 'email-1', 'accepted', 'file-1'),
    inboundActivityId('email-attachment', 'email-1', 'accepted', 'file-2'));
  assert.ok(!first.includes('SMprovider-123'));

  const event = buildActivityEvent('user-1', {
    action: ACTIVITY_ACTIONS.SMS_MESSAGE,
    outcome: ACTIVITY_OUTCOMES.IGNORED,
    source: ACTIVITY_SOURCES.SMS,
    providerRef: 'SMprovider-123',
    errorCode: 'SMS_EMPTY_MESSAGE',
  });
  assert.equal(event.provider_ref, 'SMprovider-123');
  assert.equal(event.error_code, 'SMS_EMPTY_MESSAGE');
  assert.equal(event.message_body, undefined);
});

test('writes events under the user activity subcollection', async () => {
  const calls = [];
  const firestore = {
    collection(name) {
      calls.push(['collection', name]);
      return {
        doc(uid) {
          calls.push(['doc', uid]);
          return {
            collection(childName) {
              calls.push(['collection', childName]);
              return {
                async add(event) { calls.push(['add', event]); },
              };
            },
          };
        },
      };
    },
  };

  await writeActivityEvent('user-1', {
    action: ACTIVITY_ACTIONS.ASSISTANT_CHAT,
    outcome: ACTIVITY_OUTCOMES.SUCCESS,
  }, firestore);

  assert.deepEqual(calls.slice(0, 3), [
    ['collection', 'user_activity'],
    ['doc', 'user-1'],
    ['collection', 'events'],
  ]);
  assert.equal(calls[3][1].action, 'assistant.chat');
  assert.equal(calls[3][1].outcome, 'success');
  assert.equal(calls[3][1].user_id, 'user-1');
  assert.match(calls[3][1].occurred_at, /^\d{4}-\d{2}-\d{2}T/);
});

test('uses deterministic event IDs for retry-safe processing logs', async () => {
  const writes = [];
  const firestore = {
    collection() {
      return {
        doc() {
          return {
            collection() {
              return {
                doc(id) {
                  return { async create(event) { writes.push({ id, event }); } };
                },
              };
            },
          };
        },
      };
    },
  };
  await writeActivityEvent('user-1', {
    action: ACTIVITY_ACTIONS.RECEIPT_PROCESS,
    outcome: ACTIVITY_OUTCOMES.FAILED,
    resourceId: 'receipt-1',
    eventId: 'receipt-process-receipt-1-failed',
  }, firestore);
  assert.equal(writes[0].id, 'receipt-process-receipt-1-failed');
  assert.equal(writes[0].event.resource_id, 'receipt-1');
  assert.equal(writes[0].event.eventId, undefined);
  await assert.rejects(writeActivityEvent('user-1', {
    action: ACTIVITY_ACTIONS.RECEIPT_PROCESS,
    outcome: ACTIVITY_OUTCOMES.FAILED,
    eventId: 'invalid/path',
  }, firestore), /Invalid activity event ID/);
});

test('treats an already-recorded login session as idempotent', async () => {
  let attempts = 0;
  const firestore = {
    collection: () => ({ doc: () => ({ collection: () => ({
      doc: () => ({
        async create() {
          attempts += 1;
          if (attempts > 1) throw Object.assign(new Error('Already exists'), { code: 6 });
        },
      }),
    }) }) }),
  };
  const details = {
    action: ACTIVITY_ACTIONS.AUTH_LOGIN,
    outcome: ACTIVITY_OUTCOMES.SUCCESS,
    source: ACTIVITY_SOURCES.WEB,
    authMethod: 'password',
    eventId: 'login-1800000000-web-password',
  };
  await writeActivityEvent('user-1', details, firestore);
  await writeActivityEvent('user-1', details, firestore);
  assert.equal(attempts, 2);
});

test('records a package subscribe once per subscription and plan', () => {
  const first = packageSubscribeDetails(null, 'plus', 'sub_123');
  assert.equal(first.action, ACTIVITY_ACTIONS.PACKAGE_SUBSCRIBE);
  assert.equal(first.resourceId, 'plus');
  assert.equal(first.providerRef, 'sub_123');
  assert.equal(first.eventId, 'pkgsub-sub_123-plus');
  assert.equal(buildActivityEvent('user-1', first).resource_id, 'plus');

  const repeat = packageSubscribeDetails(
    { plan_id: 'plus', stripe_subscription_id: 'sub_123', status: 'active' },
    'plus',
    'sub_123',
  );
  assert.equal(repeat, null);

  const upgrade = packageSubscribeDetails(
    { plan_id: 'plus', stripe_subscription_id: 'sub_123', status: 'active' },
    'pro',
    'sub_123',
  );
  assert.equal(upgrade.resourceId, 'pro');
  assert.equal(packageSubscribeDetails(null, 'free', 'sub_123'), null);
});
