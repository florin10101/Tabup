/**
 * Pure helpers that map between a persisted monitor row, the monitors API
 * payload, and the editable "intent" draft shape.
 */

const { budgetChips } = require('./engine');

function defaultTrackerCharts(metric) {
  return metric && metric !== 'spend' ? ['spend', metric] : ['spend'];
}

/** Saved chart list, or the default for older trackers that never stored one. */
function trackerCharts(config = {}) {
  return Array.isArray(config.charts) && config.charts.length > 0
    ? config.charts
    : defaultTrackerCharts(config.metric);
}

/** Convert an existing monitor row into the editable intent shape. */
function monitorToIntent(monitor) {
  if (monitor.type === 'budget') {
    const config = monitor.config;
    return {
      kind: 'budget',
      name: monitor.name,
      matchValues: budgetChips(config),
      amount: config.amount,
      period: config.period,
      trackOnly: config.trackOnly ?? false,
      metric: config.metric || 'spend',
      objective: config.objective || '',
      taxYear: config.taxYear ?? null,
    };
  }
  const config = monitor.config;
  return {
    kind: 'date',
    name: monitor.name,
    dueDate: config.dueDate,
    reminderDaysBefore: config.reminderDaysBefore,
    vendorName: config.vendorName ?? null,
    recurring: Boolean(config.recurrence),
    cadence: config.recurrence?.cadence ?? 'monthly',
  };
}

/**
 * Turn an intent into the `{ name, type, config }` payload the monitors API
 * expects. Pass the existing config when editing so period-tracking state
 * (e.g. a budget's lastAlertedPeriod) is preserved across the edit.
 */
function buildMonitorInput(intent, existingConfig) {
  if (intent.kind === 'budget') {
    const name = intent.name.trim() || 'Budget signal';
    const existing = existingConfig;
    const metric = intent.metric || 'spend';
    let charts = trackerCharts(existing || { metric });
    if (existing && metric !== (existing.metric || 'spend') && !charts.includes(metric)) {
      charts = [...charts, metric];
    }
    const config = {
      matchValues: intent.matchValues
        .map((chip) => ({
          value: chip.kind === 'tag' || chip.kind === 'group' ? chip.value.trim() : chip.value.trim().toLowerCase(),
          kind: chip.kind || 'semantic',
          ...(chip.exclude ? { exclude: true } : {}),
          ...(chip.resolved ? { terms: chip.terms || [], resolved: true, scope: chip.scope, itemTerms: chip.itemTerms, avoid: chip.avoid } : {}),
        }))
        .filter((chip) => chip.value),
      amount: intent.trackOnly ? 0 : intent.amount,
      period: intent.period,
      lastAlertedPeriod: existing?.lastAlertedPeriod ?? null,
      lastAlertedAmount: existing?.lastAlertedAmount ?? null,
      trackOnly: intent.trackOnly ?? false,
      ...(intent.metric && intent.metric !== 'spend' ? { metric: intent.metric } : {}),
      ...(intent.trackOnly ? { charts } : {}),
      ...(intent.objective?.trim() ? { objective: intent.objective.trim().slice(0, 500) } : {}),
      ...(intent.taxYear ? { taxYear: intent.taxYear } : {}),
    };
    return { name, type: 'budget', config };
  }

  const name = intent.name.trim() || 'Reminder';
  const config = {
    dueDate: intent.dueDate,
    label: name,
    reminderDaysBefore: intent.reminderDaysBefore,
    vendorName: intent.vendorName ?? null,
    recurrence: intent.recurring ? { cadence: intent.cadence ?? 'monthly' } : null,
  };
  return { name, type: 'date', config };
}

/** Apply partial budget-field overrides to a budget intent. */
function applyBudgetOverrides(intent, overrides) {
  return {
    ...intent,
    ...(overrides.name !== undefined ? { name: overrides.name } : {}),
    ...(overrides.matchValues !== undefined ? { matchValues: overrides.matchValues } : {}),
    ...(overrides.amount !== undefined ? { amount: overrides.amount } : {}),
    ...(overrides.period !== undefined ? { period: overrides.period } : {}),
    ...(overrides.trackOnly !== undefined ? { trackOnly: overrides.trackOnly } : {}),
    ...(overrides.metric !== undefined ? { metric: overrides.metric } : {}),
    ...(overrides.objective !== undefined ? { objective: overrides.objective } : {}),
    ...(overrides.taxYear !== undefined ? { taxYear: overrides.taxYear } : {}),
  };
}

/** Apply partial date-field overrides to a date intent. */
function applyDateOverrides(intent, overrides) {
  return {
    ...intent,
    ...(overrides.name !== undefined ? { name: overrides.name } : {}),
    ...(overrides.dueDate !== undefined ? { dueDate: overrides.dueDate } : {}),
    ...(overrides.reminderDaysBefore !== undefined
      ? { reminderDaysBefore: overrides.reminderDaysBefore }
      : {}),
    ...(overrides.vendorName !== undefined ? { vendorName: overrides.vendorName } : {}),
    ...(overrides.recurring !== undefined ? { recurring: overrides.recurring } : {}),
    ...(overrides.cadence !== undefined ? { cadence: overrides.cadence } : {}),
  };
}

module.exports = {
  monitorToIntent,
  buildMonitorInput,
  applyBudgetOverrides,
  applyDateOverrides,
  trackerCharts,
};
