const test = require('node:test');
const assert = require('node:assert/strict');
const { usageFields, usageIncrements } = require('../services/ai-usage');

test('normalizes reported usage without estimating missing tokens', () => {
  assert.deepEqual(usageFields({
    inputTokens: 120,
    outputTokens: 30,
    inputTokenDetails: { cacheReadTokens: 20 },
  }), {
    input_tokens: 120,
    output_tokens: 30,
    total_tokens: 150,
    cached_input_tokens: 20,
    cached_write_tokens: null,
  });
  assert.deepEqual(usageFields(null), {
    input_tokens: null,
    output_tokens: null,
    total_tokens: null,
    cached_input_tokens: null,
    cached_write_tokens: null,
  });
});

test('counts each model step once and reports unknown usage', () => {
  const events = [
    { status: 'succeeded', ...usageFields({ inputTokens: 100, outputTokens: 20, totalTokens: 120 }) },
    { status: 'succeeded', ...usageFields({ inputTokens: 80, outputTokens: 10, totalTokens: 90 }) },
    { status: 'failed', ...usageFields(null) },
  ];
  assert.deepEqual(usageIncrements(events), {
    request_count: 3,
    success_count: 2,
    failed_count: 1,
    unreported_count: 1,
    input_tokens: 180,
    output_tokens: 30,
    total_tokens: 210,
    cached_input_tokens: 0,
  });
});
