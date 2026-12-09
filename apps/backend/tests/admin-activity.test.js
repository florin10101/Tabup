const test = require('node:test');
const assert = require('node:assert/strict');
const { parseActivityFilters, listUserActivity, PAGE_SIZE } = require('../services/admin-activity');

test('validates activity filters and page tokens', () => {
  assert.deepEqual(parseActivityFilters(), { action: 'all', outcome: 'all', pageToken: null });
  assert.deepEqual(parseActivityFilters({ action: 'assistant.chat', outcome: 'failed', pageToken: 'event-1' }), {
    action: 'assistant.chat', outcome: 'failed', pageToken: 'event-1',
  });
  assert.equal(parseActivityFilters({ action: 'receipt.upload', outcome: 'accepted' }).outcome, 'accepted');
  assert.equal(parseActivityFilters({ action: 'sms.message', outcome: 'ignored' }).outcome, 'ignored');
  assert.equal(parseActivityFilters({ action: 'email.text', outcome: 'duplicate' }).outcome, 'duplicate');
  assert.equal(parseActivityFilters({ action: 'signal.create', outcome: 'success' }).action, 'signal.create');
  assert.equal(parseActivityFilters({ action: 'signal.pause', outcome: 'failed' }).action, 'signal.pause');
  assert.throws(() => parseActivityFilters({ action: 'unknown' }), /Invalid activity action/);
  assert.throws(() => parseActivityFilters({ outcome: 'unknown' }), /Invalid activity outcome/);
  assert.throws(() => parseActivityFilters({ pageToken: ['event-1'] }), /Invalid activity page/);
});

function fakeFirestore(events, calls) {
  const query = {
    where(field, operation, value) { calls.push(['where', field, operation, value]); return this; },
    orderBy(field, direction) { calls.push(['orderBy', field, direction]); return this; },
    limit(value) { calls.push(['limit', value]); return this; },
    startAfter(cursor) { calls.push(['startAfter', cursor.id]); return this; },
    async get() { return { docs: events }; },
    doc(id) {
      return { async get() { return events.find((event) => event.id === id) || { exists: false }; } };
    },
  };
  return {
    collection(name) {
      assert.equal(name, 'user_activity');
      return {
        doc(uid) {
          assert.equal(uid, 'user-1');
          return { collection(child) { assert.equal(child, 'events'); return query; } };
        },
      };
    },
  };
}

test('uses server-side filters and returns only one page of safe event fields', async () => {
  const calls = [];
  const events = Array.from({ length: PAGE_SIZE + 1 }, (_, index) => ({
    id: `event-${index}`,
    exists: true,
    data: () => ({
      action: 'assistant.chat', outcome: 'failed', source: 'app',
      occurred_at: '2026-10-27T06:50:00.000Z', error_code: 'ASSISTANT_CHAT_FAILED',
      auth_method: 'password',
      provider_ref: 'SMprovider-123',
      sensitive_data: 'must not be returned',
    }),
  }));
  const result = await listUserActivity(fakeFirestore(events, calls), 'user-1', {
    action: 'assistant.chat', outcome: 'failed',
  });

  assert.deepEqual(calls, [
    ['where', 'action', '==', 'assistant.chat'],
    ['where', 'outcome', '==', 'failed'],
    ['orderBy', 'occurred_at', 'desc'],
    ['limit', PAGE_SIZE + 1],
  ]);
  assert.equal(result.events.length, PAGE_SIZE);
  assert.equal(result.nextPageToken, 'event-19');
  assert.equal(result.events[0].sensitive_data, undefined);
  assert.equal(result.events[0].error_code, 'ASSISTANT_CHAT_FAILED');
  assert.equal(result.events[0].auth_method, 'password');
  assert.equal(result.events[0].provider_ref, 'SMprovider-123');
});

test('rejects a cursor from another filter', async () => {
  const calls = [];
  const events = [{ id: 'event-1', exists: true, data: () => ({ action: 'assistant.chat', outcome: 'success' }) }];
  await assert.rejects(
    listUserActivity(fakeFirestore(events, calls), 'user-1', {
      action: 'receipt.create.manual', pageToken: 'event-1',
    }),
    /Invalid activity page/,
  );
});
