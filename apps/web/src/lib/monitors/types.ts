/**
 * Monitor & Alert Types
 *
 * A "monitor" is a standing rule the user (or the AI) sets up once; the
 * engine evaluates it against receipts and produces "alerts" (notifications)
 * when it fires. Two monitor types exist today:
 *
 * - budget: fires when spend in a category/vendor crosses an amount within
 *   a recurring period (weekly/monthly/annual).
 * - date: a one-time date-based reminder (return deadlines, warranty
 *   expirations, or anything the AI/user schedules) that fires once as the
 *   due date approaches.
 */

export type MonitorType = "budget" | "date"
export type MonitorStatus = "active" | "paused" | "completed"
export type CreatedBy = "user" | "ai"
export type AlertSeverity = "info" | "warning" | "critical"

export type BudgetPeriod = "weekly" | "monthly" | "annual"

/**
 * What a tracker charts over time: total matched spend, the average price paid
 * per matching item (a price history), or how many purchases matched.
 */
export type TrackerMetric = "spend" | "avg_price" | "purchases"
/** @deprecated Superseded by per-chip `SignalChip.kind`. Kept only so legacy stored configs still type-check. */
export type BudgetMatchType = "tag" | "vendor" | "all"

/**
 * A single keyword chip in a budget signal's scope. "literal" chips match a
 * receipt's vendor name exactly/as a substring (e.g. "Home Depot"); "semantic"
 * chips match a broader concept via GPT-6-Luna (e.g. "fish" catching salmon,
 * tuna, sushi), with keyword fallback. Multiple chips of either kind combine
 * with OR - a receipt counts if it matches ANY chip.
 */
export type SignalChipKind = "literal" | "semantic" | "tag" | "group"

export interface SignalChip {
  value: string
  kind: SignalChipKind
  exclude?: boolean
  /** Optional related terms used by semantic matching (server-resolved). */
  terms?: string[]
  scope?: "receipt" | "item"
  itemTerms?: string[]
  avoid?: string[]
  /** Whether the chip's kind/terms have been resolved by the model. */
  resolved?: boolean
}

export interface ObjectiveProfile {
  objective: string
  tags: string[]
  terms: string[]
  vendors?: string[]
  version?: number
}

export interface BudgetMonitorConfig {
  /**
   * The keyword chips defining this signal's scope. An empty array tracks
   * ALL spending. Legacy rows may still store a flat `string[]` here plus a
   * top-level `matchType` - see `lib/monitors/engine.ts`'s `budgetChips()`,
   * which normalizes both shapes into `SignalChip[]` at read time.
   */
  matchValues: SignalChip[]
  /** @deprecated Legacy field from before per-chip kinds. Only read for migrating old rows. */
  matchType?: BudgetMatchType
  /** Threshold amount in dollars. Ignored (treated as no threshold) when trackOnly is true. */
  amount: number
  period: BudgetPeriod
  /** Last period key ("2026-08" or "2026-W32") an alert was already sent for. */
  lastAlertedPeriod?: string | null
  /**
   * Spend total at the moment of the last alert within lastAlertedPeriod.
   * Lets the monitor re-fire when a new matching expense pushes spend
   * higher than that, instead of only alerting once per period.
   */
  lastAlertedAmount?: number | null
  /**
   * When true, this monitor is a saved filter/tracker only - it never fires
   * an alert, it just gives the user a dedicated view onto matching spend.
   * Undefined/false preserves today's alert behavior.
   */
  trackOnly?: boolean
  /** Default metric a tracker charts. Undefined means "spend". Ignored by alerting signals. */
  metric?: TrackerMetric
  /**
   * The chart views shown on a tracker's page, in order. Saved whenever the user
   * adds or removes a chart. Absent on older rows; see `trackerCharts()` for the default.
   */
  charts?: TrackerMetric[]
  objective?: string
  objectiveChip?: SignalChip
  objectiveProfile?: ObjectiveProfile
  taxYear?: number | null
}

export type MatchVerdict = "likely" | "maybe" | "no"
export type MatchStatus = "pending" | "confirmed" | "dismissed"

export interface SignalMatch {
  id: string
  monitor_id: string
  receipt_id: string
  item_key: string
  item_name: string
  amount: number
  verdict: MatchVerdict
  reason: string
  status: MatchStatus
  input_hash: string
  judged_at: string
  reviewed_at: string | null
}

export type RecurrenceCadence = "monthly" | "annual"

export type SignalReferenceKind = "url" | "phone" | "address" | "email" | "note"

/** Supporting info attached to a reminder - a link, phone number, address, etc. */
export interface SignalReference {
  id: string
  kind: SignalReferenceKind
  /** Optional short title, e.g. "Return portal" or "Customer service". */
  label?: string
  value: string
}

export interface DateMonitorConfig {
  /** ISO date (YYYY-MM-DD) the reminder is about. */
  dueDate: string
  /** Free-text label, e.g. "Return window for Target purchase". */
  label: string
  /** How many days before dueDate the first alert should fire. */
  reminderDaysBefore: number
  /** Optional vendor name for context in the alert copy. */
  vendorName?: string | null
  /**
   * When set, this is a repeating reminder (subscription renewal, rent, a
   * recurring bill) - after it fires, dueDate advances to the next cycle
   * instead of the monitor completing. Undefined = one-time reminder
   * (today's behavior, e.g. return windows).
   */
  recurrence?: { cadence: RecurrenceCadence } | null
  /** User-added supporting info (links, phone numbers, addresses) shown on the signal page. */
  references?: SignalReference[]
}

export type MonitorConfig = BudgetMonitorConfig | DateMonitorConfig

/**
 * Normalized, pre-computed status for a monitor (spend/progress for budgets,
 * days-until-due for reminders). Produced by lib/monitors/engine.ts's
 * describeMonitorStatus and attached server-side so every consumer - the
 * unified monitors list, the assistant's chat cards - renders from the same
 * numbers instead of recomputing them.
 */
export interface MonitorStatusSummary {
  kind: MonitorType
  scopeLabel: string
  isTrackOnly: boolean
  isRecurring: boolean
  recurrenceCadence: RecurrenceCadence | null
  spent: number | null
  amount: number | null
  period: BudgetPeriod | null
  progressPct: number | null
  dueDate: string | null
  daysUntilDue: number | null
  isOverdue: boolean
  lastAlertText: string | null
  /** The model is still deciding which receipts belong, so `spent` is not final yet. */
  isReviewing?: boolean
}

export interface MonitorRow {
  id: string
  user_id: string
  name: string
  type: MonitorType
  status: MonitorStatus
  config: MonitorConfig
  source_receipt_id: string | null
  created_by: CreatedBy
  last_triggered_at: string | null
  created_at: string
  updated_at: string
  /** Present when the API attaches it (e.g. GET /api/monitors); absent on raw DB rows. */
  status_summary?: MonitorStatusSummary
}

export interface AlertRow {
  id: string
  user_id: string
  monitor_id: string | null
  title: string
  message: string
  severity: AlertSeverity
  read: boolean
  data: Record<string, unknown>
  created_at: string
}
