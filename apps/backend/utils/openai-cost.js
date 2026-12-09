// USD per 1M tokens, Standard processing, short context. Checked 2026-10-26:
// https://developers.openai.com/api/docs/pricing
const MODEL_RATES = Object.freeze({
  'gpt-6-luna': { input: 0.10, cachedInput: 0.01, cacheWrite: 0.125, output: 0.50 },
  'gpt-6.1-sol': { input: 2.00, cachedInput: 0.10, cacheWrite: 2.50, output: 10.00 },
  'gpt-6-astra': { input: 10.00, cachedInput: 1.00, cacheWrite: 12.50, output: 50.00 },
});

function validTokens(value) {
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function estimateOpenAiCost(event) {
  const rates = Object.hasOwn(MODEL_RATES, event?.model)
    ? MODEL_RATES[event.model]
    : null;
  const input = validTokens(event?.input_tokens);
  const output = validTokens(event?.output_tokens);
  if (!rates || input === null || output === null) return null;

  const cachedInput = validTokens(event.cached_input_tokens) ?? 0;
  const cacheWrite = validTokens(event.cached_write_tokens) ?? 0;
  if (cachedInput + cacheWrite > input) return null;

  // GPT-6 requests above 272K input tokens use long-context rates for the
  // entire request. Cache writes use the 30-minute rate when tracked.
  const longContext = input > 272000;
  const inputMultiplier = longContext ? 2 : 1;
  const outputMultiplier = longContext ? 1.5 : 1;
  return (
    (input - cachedInput - cacheWrite) * rates.input * inputMultiplier
    + cachedInput * rates.cachedInput * inputMultiplier
    + cacheWrite * rates.cacheWrite * inputMultiplier
    + output * rates.output * outputMultiplier
  ) / 1000000;
}

function summarizeOpenAiCost(events, now = new Date()) {
  const firstDay = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const summary = {
    allTimeUsd: 0,
    last30DaysUsd: 0,
    pricedRequests: 0,
    pricedLast30DaysRequests: 0,
    unpricedRequests: 0,
    byFeatureUsd: {},
  };

  for (const event of events) {
    const cost = estimateOpenAiCost(event);
    if (cost === null) {
      summary.unpricedRequests += 1;
      continue;
    }
    summary.pricedRequests += 1;
    summary.allTimeUsd += cost;
    if (String(event.created_at || '').slice(0, 10) >= firstDay) {
      summary.last30DaysUsd += cost;
      summary.pricedLast30DaysRequests += 1;
    }
    const feature = event.feature || 'other';
    summary.byFeatureUsd[feature] = (summary.byFeatureUsd[feature] || 0) + cost;
  }
  return summary;
}

module.exports = { estimateOpenAiCost, summarizeOpenAiCost };
