const { randomUUID } = require('node:crypto');
const { admin, db } = require('../config/firebase');

function tokenCount(value) {
  return Number.isFinite(value) && value >= 0 ? Math.trunc(value) : null;
}

function usageFields(usage) {
  const inputTokens = tokenCount(usage?.inputTokens);
  const outputTokens = tokenCount(usage?.outputTokens);
  const totalTokens = tokenCount(usage?.totalTokens)
    ?? (inputTokens !== null && outputTokens !== null ? inputTokens + outputTokens : null);
  return {
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    total_tokens: totalTokens,
    cached_input_tokens: tokenCount(usage?.inputTokenDetails?.cacheReadTokens),
    cached_write_tokens: tokenCount(usage?.inputTokenDetails?.cacheWriteTokens),
  };
}

function usageIncrements(events) {
  const totals = {
    request_count: events.length,
    success_count: events.filter((event) => event.status === 'succeeded').length,
    failed_count: events.filter((event) => event.status === 'failed').length,
    unreported_count: events.filter((event) => event.total_tokens === null).length,
    input_tokens: 0,
    output_tokens: 0,
    total_tokens: 0,
    cached_input_tokens: 0,
  };
  for (const event of events) {
    totals.input_tokens += event.input_tokens || 0;
    totals.output_tokens += event.output_tokens || 0;
    totals.total_tokens += event.total_tokens || 0;
    totals.cached_input_tokens += event.cached_input_tokens || 0;
  }
  return totals;
}

function incrementMap(totals) {
  return Object.fromEntries(
    Object.entries(totals).map(([key, value]) => [key, admin.firestore.FieldValue.increment(value)])
  );
}

async function saveUsageEvents(userId, feature, events) {
  if (!userId || events.length === 0) return;
  const usageRef = db.collection('ai_usage').doc(userId);
  const byDay = new Map();
  const batch = db.batch();

  for (const event of events) {
    batch.create(usageRef.collection('events').doc(), event);
    const day = event.created_at.slice(0, 10);
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(event);
  }

  const summary = usageIncrements(events);
  batch.set(usageRef, {
    ...incrementMap(summary),
    features: { [feature]: incrementMap(summary) },
  }, { merge: true });
  for (const [day, dayEvents] of byDay) {
    const dailySummary = usageIncrements(dayEvents);
    batch.set(usageRef.collection('daily').doc(day), {
      ...incrementMap(dailySummary),
      features: { [feature]: incrementMap(dailySummary) },
    }, { merge: true });
  }
  await batch.commit();
}

async function persistSafely(userId, feature, events) {
  try {
    await saveUsageEvents(userId, feature, events);
  } catch (error) {
    // Usage accounting must never turn a successful receipt/chat operation into a failure.
    console.error('[ai-usage] Failed to save usage:', error);
  }
}

function stepEvent({ step, index, feature, modelId, operationId, status = 'succeeded' }) {
  const response = step.response || {};
  return {
    provider: 'openai',
    feature,
    model: response.modelId || modelId,
    operation_id: operationId,
    step_index: index,
    provider_response_id: response.id || null,
    status,
    created_at: response.timestamp instanceof Date
      ? response.timestamp.toISOString()
      : new Date().toISOString(),
    ...usageFields(step.usage),
  };
}

async function trackedGeneration(kind, { userId, feature, modelId, ...options }) {
  if (!userId || !feature || !modelId) {
    throw new Error('AI usage tracking requires userId, feature, and modelId');
  }

  const { generateText, generateObject } = await import('ai');
  const generate = kind === 'text' ? generateText : generateObject;
  const operationId = randomUUID();
  const completedSteps = [];
  const onStepFinish = options.onStepFinish;

  try {
    const result = await generate({
      ...options,
      onStepFinish: async (step) => {
        completedSteps.push(step);
        if (onStepFinish) await onStepFinish(step);
      },
    });
    const steps = result.steps?.length ? result.steps : completedSteps;
    const recorded = steps.length
      ? steps.map((step, index) => stepEvent({ step, index, feature, modelId, operationId }))
      : [stepEvent({
        step: { usage: result.totalUsage || result.usage, response: result.response },
        index: 0, feature, modelId, operationId,
      })];
    await persistSafely(userId, feature, recorded);
    return result;
  } catch (error) {
    const recorded = completedSteps.map((step, index) =>
      stepEvent({ step, index, feature, modelId, operationId })
    );
    if (recorded.length === 0) {
      recorded.push(stepEvent({
        step: { usage: error?.usage, response: error?.response },
        index: 0, feature, modelId, operationId, status: 'failed',
      }));
    }
    await persistSafely(userId, feature, recorded);
    throw error;
  }
}

function generateTrackedText(options) {
  return trackedGeneration('text', options);
}

function generateTrackedObject(options) {
  return trackedGeneration('object', options);
}

module.exports = {
  generateTrackedText,
  generateTrackedObject,
  usageFields,
  usageIncrements,
};
