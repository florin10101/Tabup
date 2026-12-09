const test = require('node:test');
const assert = require('node:assert/strict');
const {
  ASSISTANT_QUERY_FEATURES,
  TREND_DAYS,
  buildDaySeries,
  buildReceiptTrends,
  buildUserTrends,
  countReceiptHealth,
  countSignals,
  summarizeAiFromEvents,
  summarizeAiFromSummaries,
} = require('../services/admin-analytics');
const { estimateOpenAiCost } = require('../utils/openai-cost');

test('assistant query features cover chat and SMS assistants', () => {
  assert.deepEqual([...ASSISTANT_QUERY_FEATURES], ['assistant_chat', 'sms_assistant']);
});

test('buildDaySeries returns zero-filled trailing days', () => {
  const series = buildDaySeries(3, new Date('2026-11-01T12:00:00.000Z'));
  assert.equal(TREND_DAYS, 30);
  assert.deepEqual(series.map((row) => row.day), [
    '2026-10-30',
    '2026-10-31',
    '2026-11-01',
  ]);
});

test('buildReceiptTrends buckets channel and health rates by day', () => {
  const now = new Date('2026-11-01T12:00:00.000Z');
  const trends = buildReceiptTrends([
    { created_at: '2026-11-01T10:00:00.000Z', source: 'manual', processing_status: 'completed' },
    { created_at: '2026-11-01T11:00:00.000Z', source: 'email-entry', processing_status: 'failed' },
    { created_at: '2026-11-01T11:30:00.000Z', source: 'sms-upload', duplicate_status: 'duplicate' },
    { created_at: '2026-11-01T11:45:00.000Z', source: 'mileage', tags: ['Mileage Entry'], processing_status: 'completed' },
    { created_at: '2026-10-01T00:00:00.000Z', source: 'manual', processing_status: 'completed' },
  ], 3, now);

  const latest = trends.receiptsByChannel.at(-1);
  assert.equal(latest.day, '2026-11-01');
  assert.deepEqual(
    { manual: latest.manual, email: latest.email, sms: latest.sms, total: latest.total },
    { manual: 1, email: 1, sms: 1, total: 3 },
  );

  const health = trends.receiptHealth.at(-1);
  assert.equal(health.total, 4);
  assert.equal(health.failed, 1);
  assert.equal(health.duplicate, 1);
  assert.equal(health.failedRate, 25);
  assert.equal(health.duplicateRate, 25);
});

test('buildUserTrends counts new users and trailing 7-day actives', () => {
  const now = new Date('2026-11-01T12:00:00.000Z');
  const series = buildUserTrends([
    { createdAt: '2026-11-01T01:00:00.000Z', lastSignInAt: '2026-11-01T02:00:00.000Z' },
    { createdAt: '2026-10-20T00:00:00.000Z', lastSignInAt: '2026-10-28T00:00:00.000Z' },
    { createdAt: '2026-09-01T00:00:00.000Z', lastSignInAt: '2026-10-01T00:00:00.000Z' },
  ], 3, now);

  const latest = series.at(-1);
  assert.equal(latest.newUsers, 1);
  assert.equal(latest.active7d, 2);
});

test('countReceiptHealth separates duplicates from processing status', () => {
  assert.deepEqual(countReceiptHealth([
    { processing_status: 'completed' },
    { processing_status: 'failed' },
    { processing_status: 'pending' },
    { processing_status: 'processing' },
    { processing_status: 'completed', duplicate_status: 'duplicate' },
    { processing_status: 'weird' },
  ]), {
    completed: 1,
    pending: 1,
    processing: 1,
    failed: 1,
    duplicate: 1,
    other: 1,
  });
});

test('countSignals tracks status snapshot', () => {
  const docs = [
    { data: () => ({ status: 'active' }) },
    { data: () => ({ status: 'paused' }) },
    { data: () => ({ status: 'completed' }) },
    { data: () => ({ status: 'mystery' }) },
  ];
  assert.deepEqual(countSignals(docs), {
    total: 4,
    byStatus: { active: 1, paused: 1, completed: 1, other: 1 },
  });
});

test('summarizeAiFromSummaries totals tokens and assistant query requests', () => {
  const docs = [
    {
      data: () => ({
        input_tokens: 100,
        output_tokens: 40,
        total_tokens: 140,
        features: {
          assistant_chat: { request_count: 3, input_tokens: 90, output_tokens: 30, total_tokens: 120 },
          receipt_extraction: { request_count: 10, input_tokens: 10, output_tokens: 10, total_tokens: 20 },
        },
      }),
    },
    {
      data: () => ({
        input_tokens: 50,
        output_tokens: 10,
        total_tokens: 60,
        features: {
          sms_assistant: { request_count: 2, input_tokens: 50, output_tokens: 10, total_tokens: 60 },
          assistant_web_search: { request_count: 5, input_tokens: 0, output_tokens: 0, total_tokens: 0 },
        },
      }),
    },
  ];

  const summary = summarizeAiFromSummaries(docs);
  assert.deepEqual(summary.tokens, { input: 150, output: 50, total: 200 });
  assert.equal(summary.assistantQueries, 5);
  assert.deepEqual(summary.assistantByFeature, { assistant_chat: 3, sms_assistant: 2 });
});

test('summarizeAiFromEvents computes cost and ranks top users', () => {
  const priced = {
    feature: 'assistant_chat',
    model: 'gpt-6.1-sol',
    input_tokens: 1_000_000,
    output_tokens: 500_000,
    total_tokens: 1_500_000,
    cached_input_tokens: 0,
  };
  const expected = estimateOpenAiCost(priced);
  assert.ok(expected > 0);

  const summary = summarizeAiFromEvents([
    {
      uid: 'u-expensive',
      events: [priced, { ...priced, feature: 'sms_assistant' }],
    },
    {
      uid: 'u-cheap',
      events: [{
        feature: 'receipt_extraction',
        model: 'unknown-model',
        input_tokens: 10,
        output_tokens: 5,
        total_tokens: 15,
      }],
    },
  ]);

  assert.equal(summary.assistantQueries, 2);
  assert.equal(summary.cost.pricedRequests, 2);
  assert.equal(summary.cost.unpricedRequests, 1);
  assert.ok(Math.abs(summary.cost.estimatedUsd - expected * 2) < 1e-9);
  assert.equal(summary.topUsers[0].uid, 'u-expensive');
  assert.equal(summary.topUsers[0].requestCount, 2);
  assert.equal(summary.events.length, 3);
});
