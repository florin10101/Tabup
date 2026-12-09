const test = require('node:test');
const assert = require('node:assert/strict');
const { estimateOpenAiCost, summarizeOpenAiCost } = require('../utils/openai-cost');

test('estimates Luna usage with cached reads and writes', () => {
  const cost = estimateOpenAiCost({
    model: 'gpt-6-luna', input_tokens: 1000, output_tokens: 500,
    cached_input_tokens: 200, cached_write_tokens: 100,
  });
  assert.equal(cost, 0.0003345);
});

test('applies long-context rates to the whole request', () => {
  const cost = estimateOpenAiCost({ model: 'gpt-6-luna', input_tokens: 272001, output_tokens: 100 });
  assert.equal(cost, ((272001 * 0.2) + (100 * 0.75)) / 1000000);
});

test('leaves unknown model or missing usage unpriced', () => {
  assert.equal(estimateOpenAiCost({ model: 'other-model', input_tokens: 100, output_tokens: 10 }), null);
  assert.equal(estimateOpenAiCost({ model: '__proto__', input_tokens: 100, output_tokens: 10 }), null);
  assert.equal(estimateOpenAiCost({ model: 'gpt-6-luna', input_tokens: null, output_tokens: 10 }), null);
  assert.equal(estimateOpenAiCost({ model: 'gpt-6-luna', input_tokens: 100, output_tokens: 10, cached_input_tokens: 150 }), null);
});

test('summarizes all-time, 30-day, and feature estimates without hiding gaps', () => {
  const recent = { model: 'gpt-6-luna', feature: 'assistant_chat', created_at: '2026-10-26T10:00:00Z', input_tokens: 1000, output_tokens: 0 };
  const old = { model: 'gpt-6-luna', feature: 'receipt_search', created_at: '2026-08-01T10:00:00Z', input_tokens: 1000, output_tokens: 0 };
  const result = summarizeOpenAiCost([recent, old, { model: 'unknown', feature: 'assistant_chat' }], new Date('2026-10-26T12:00:00Z'));
  assert.equal(result.allTimeUsd, 0.0002);
  assert.equal(result.last30DaysUsd, 0.0001);
  assert.equal(result.pricedRequests, 2);
  assert.equal(result.pricedLast30DaysRequests, 1);
  assert.equal(result.unpricedRequests, 1);
  assert.deepEqual(result.byFeatureUsd, { assistant_chat: 0.0001, receipt_search: 0.0001 });
});
