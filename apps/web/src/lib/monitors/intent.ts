/**
 * Pure helpers that map between a persisted monitor row, the monitors API
 * payload, and the editable "intent" draft shape. Kept framework-free (no
 * "use client") so both the server-side propose tools and the client draft
 * card can share one source of truth for the conversion.
 */

import type { BudgetIntent, DateIntent, MonitorIntent } from "./parse-schema"
import type { BudgetMonitorConfig, DateMonitorConfig, MonitorConfig, MonitorRow } from "./types"
import { budgetChips } from "./engine"
import { trackerCharts } from "./tracker"

/** Convert an existing monitor row into the editable intent shape. */
export function monitorToIntent(monitor: MonitorRow): MonitorIntent {
  if (monitor.type === "budget") {
    const config = monitor.config as BudgetMonitorConfig
    return {
      kind: "budget",
      name: monitor.name,
      matchValues: budgetChips(config),
      amount: config.amount,
      period: config.period,
      trackOnly: config.trackOnly ?? false,
      metric: config.metric ?? "spend",
      objective: config.objective ?? "",
      taxYear: config.taxYear ?? null,
    }
  }
  const config = monitor.config as DateMonitorConfig
  return {
    kind: "date",
    name: monitor.name,
    dueDate: config.dueDate,
    reminderDaysBefore: config.reminderDaysBefore,
    vendorName: config.vendorName ?? null,
    recurring: Boolean(config.recurrence),
    cadence: config.recurrence?.cadence ?? "monthly",
    references: config.references ?? [],
  }
}

/**
 * Turn an intent into the `{ name, type, config }` payload the monitors API
 * expects. Pass the existing config when editing so period-tracking state
 * (e.g. a budget's lastAlertedPeriod) is preserved across the edit.
 */
export function buildMonitorInput(
  intent: MonitorIntent,
  existingConfig?: MonitorConfig | null,
): { name: string; type: "budget" | "date"; config: Record<string, unknown> } {
  if (intent.kind === "budget") {
    const name = intent.name.trim() || "Budget signal"
    const existing = existingConfig as BudgetMonitorConfig | undefined
    const metric = intent.metric ?? "spend"
    const objective = intent.objective?.trim().slice(0, 500) ?? ""
    const trackOnly = intent.trackOnly ?? false
    // Keep the chart views the user already chose; only add the new metric's chart when they change it.
    let charts = trackerCharts(existing ?? { metric })
    if (existing && metric !== (existing.metric ?? "spend") && !charts.includes(metric)) charts = [...charts, metric]
    const config: BudgetMonitorConfig = {
      matchValues: intent.matchValues
        .map((chip) => ({
          value: chip.kind === "tag" || chip.kind === "group" ? chip.value.trim() : chip.value.trim().toLowerCase(),
          kind: chip.kind ?? ("semantic" as const),
          ...(chip.exclude ? { exclude: true } : {}),
          ...(chip.resolved
            ? { terms: chip.terms ?? [], resolved: true, scope: chip.scope, itemTerms: chip.itemTerms, avoid: chip.avoid }
            : {}),
        }))
        .filter((chip) => chip.value),
      amount: trackOnly ? 0 : intent.amount,
      period: intent.period,
      lastAlertedPeriod: existing?.lastAlertedPeriod ?? null,
      lastAlertedAmount: existing?.lastAlertedAmount ?? null,
      trackOnly,
      ...(intent.metric && intent.metric !== "spend" ? { metric: intent.metric } : {}),
      ...(trackOnly ? { charts } : {}),
      ...(objective ? { objective } : {}),
      ...(intent.taxYear ? { taxYear: intent.taxYear } : {}),
    }
    return { name, type: "budget", config: config as unknown as Record<string, unknown> }
  }

  const name = intent.name.trim() || "Reminder"
  const references = (intent.references ?? [])
    .map((reference) => ({
      id: reference.id || crypto.randomUUID(),
      kind: reference.kind,
      value: reference.value.trim(),
      ...(reference.label?.trim() ? { label: reference.label.trim() } : {}),
    }))
    .filter((reference) => reference.value)
  const config: DateMonitorConfig = {
    dueDate: intent.dueDate,
    label: name,
    reminderDaysBefore: intent.reminderDaysBefore,
    vendorName: intent.vendorName ?? null,
    recurrence: intent.recurring ? { cadence: intent.cadence ?? "monthly" } : null,
    ...(references.length > 0 ? { references } : {}),
  }
  return { name, type: "date", config: config as unknown as Record<string, unknown> }
}

/** Apply partial budget-field overrides to a budget intent. */
export function applyBudgetOverrides(intent: BudgetIntent, overrides: Partial<BudgetIntent>): BudgetIntent {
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
  }
}

/** Apply partial date-field overrides to a date intent. */
export function applyDateOverrides(intent: DateIntent, overrides: Partial<DateIntent>): DateIntent {
  return {
    ...intent,
    ...(overrides.name !== undefined ? { name: overrides.name } : {}),
    ...(overrides.dueDate !== undefined ? { dueDate: overrides.dueDate } : {}),
    ...(overrides.reminderDaysBefore !== undefined ? { reminderDaysBefore: overrides.reminderDaysBefore } : {}),
    ...(overrides.vendorName !== undefined ? { vendorName: overrides.vendorName } : {}),
    ...(overrides.recurring !== undefined ? { recurring: overrides.recurring } : {}),
    ...(overrides.cadence !== undefined ? { cadence: overrides.cadence } : {}),
    ...(overrides.references !== undefined ? { references: overrides.references } : {}),
  }
}
