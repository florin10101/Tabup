const test = require('node:test');
const assert = require('node:assert/strict');
const { eventGroup, filterAndPageAiEvents } = require('../utils/admin-ai-events');

test('AI request features map to admin filters', () => {
  assert.equal(eventGroup('assistant_chat'), 'assistant');
  assert.equal(eventGroup('sms_assistant'), 'assistant');
  assert.equal(eventGroup('receipt_extraction'), 'receipts');
  assert.equal(eventGroup('assistant_receipt_read'), 'receipts');
  assert.equal(eventGroup('signal_search'), 'signals');
  assert.equal(eventGroup('new_feature'), 'other');
});

test('filtering includes matches beyond the first unfiltered page', () => {
  const events = [
    ...Array.from({ length: 25 }, (_, index) => ({ id: `chat-${index}`, feature: 'assistant_chat', created_at: `2026-10-25T00:00:${String(index).padStart(2, '0')}Z` })),
    { id: 'signal-1', feature: 'signal_search', created_at: '2026-10-20T00:00:00Z' },
    { id: 'signal-2', feature: 'signal_setup', created_at: '2026-10-19T00:00:00Z' },
  ];
  const page = filterAndPageAiEvents(events, 'signals');
  assert.deepEqual(page.documents.map((event) => event.id), ['signal-1', 'signal-2']);
  assert.equal(page.nextPageToken, null);
});

test('pagination stays within a filter and rejects foreign cursors', () => {
  const events = [
    { id: 'a', feature: 'receipt_search', created_at: '2026-10-25' },
    { id: 'b', feature: 'assistant_chat', created_at: '2026-10-24' },
    { id: 'c', feature: 'email_receipt', created_at: '2026-10-23' },
    { id: 'd', feature: 'receipt_extraction', created_at: '2026-10-22' },
  ];
  const first = filterAndPageAiEvents(events, 'receipts', null, 2);
  assert.deepEqual(first.documents.map((event) => event.id), ['a', 'c']);
  assert.equal(first.nextPageToken, 'c');
  const second = filterAndPageAiEvents(events, 'receipts', first.nextPageToken, 2);
  assert.deepEqual(second.documents.map((event) => event.id), ['d']);
  assert.equal(second.nextPageToken, null);
  assert.equal(filterAndPageAiEvents(events, 'receipts', 'b'), null);
  assert.equal(filterAndPageAiEvents(events, 'invalid'), null);
});
