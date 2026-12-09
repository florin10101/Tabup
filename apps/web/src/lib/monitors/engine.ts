/**
 * Monitor Evaluation Engine
 *
 * Pure functions that decide whether a monitor should fire. No I/O here —
 * lib/monitors/sweep.ts wires these into the database layer.
 */

import type {
  BudgetMonitorConfig,
  BudgetPeriod,
  DateMonitorConfig,
  MonitorRow,
  MonitorStatusSummary,
  RecurrenceCadence,
  SignalChip,
  SignalMatch,
} from "./types"
import type { MonitorLineItem, MonitorReceipt } from "./use-monitors"

/**
 * Reads a budget config's scope as normalized chips, migrating legacy rows
 * that stored a single `matchType` plus a flat `string[]` in `matchValues`
 * (pre-chip shape) — vendor-typed legacy values become "literal" chips,
 * tag-typed ones become "semantic" chips, "all"-typed ones become no chips.
 * Every matching function below reads through this so old and new rows
 * behave identically without a data migration.
 */
export function budgetChips(config: BudgetMonitorConfig): SignalChip[] {
  const raw = config.matchValues as unknown
  if (!Array.isArray(raw) || raw.length === 0) return []
  if (typeof raw[0] === "string") {
    const kind: SignalChip["kind"] = config.matchType === "vendor" ? "literal" : "semantic"
    return (raw as string[]).filter(Boolean).map((value) => ({ value, kind }))
  }
  return raw as SignalChip[]
}

/** Chips that add receipts to the signal (blank values ignored). */
export function positiveChips(config: BudgetMonitorConfig): SignalChip[] {
  return budgetChips(config).filter((chip) => !chip.exclude && chip.value.trim())
}

/** Chips that remove receipts from the signal (blank values ignored). */
export function excludeChips(config: BudgetMonitorConfig): SignalChip[] {
  return budgetChips(config).filter((chip) => chip.exclude && chip.value.trim())
}

export function joinValues(values: string[]): string {
  if (values.length <= 1) return values[0] ?? ""
  if (values.length === 2) return `${values[0]} or ${values[1]}`
  return `${values.slice(0, -1).join(", ")}, or ${values[values.length - 1]}`
}

function isoDay(value: string | null | undefined): string | null {
  if (!value) return null
  return value.split("T")[0]
}

export function effectiveDate(receipt: MonitorReceipt): string | null {
  return isoDay(receipt.receipt_date) ?? isoDay(receipt.created_at)
}

/** Monday-start ISO week key, e.g. "2026-W32". */
function weekKey(date: Date): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
  const dayNum = (d.getUTCDay() + 6) % 7 // Monday = 0
  d.setUTCDate(d.getUTCDate() - dayNum + 3)
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4))
  const week = 1 + Math.round(((d.getTime() - firstThursday.getTime()) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7)
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`
}

function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`
}

function yearKey(date: Date): string {
  return `${date.getFullYear()}`
}

/** Inclusive start date (YYYY-MM-DD) for the period containing `now`. */
export function currentPeriodBounds(period: "weekly" | "monthly" | "annual", now: Date = new Date()) {
  if (period === "weekly") {
    const start = new Date(now)
    const dayNum = (start.getDay() + 6) % 7 // Monday = 0
    start.setDate(start.getDate() - dayNum)
    return { periodKey: weekKey(now), start: isoDay(start.toISOString())! }
  }
  if (period === "annual") {
    const start = new Date(now.getFullYear(), 0, 1)
    return { periodKey: yearKey(now), start: isoDay(start.toISOString())! }
  }
  const start = new Date(now.getFullYear(), now.getMonth(), 1)
  return { periodKey: monthKey(now), start: isoDay(start.toISOString())! }
}

/** Jan 1 - Dec 31 of a calendar year, as YYYY-MM-DD strings. */
export function taxYearBounds(year: number): { start: string; end: string } {
  return { start: `${year}-01-01`, end: `${year}-12-31` }
}

/**
 * The date window a budget signal looks at. A set `taxYear` pins it to that
 * calendar year and overrides `period`; otherwise it is the current recurring
 * period up to today.
 */
export function periodBoundsFor(
  config: BudgetMonitorConfig,
  now: Date = new Date(),
): { periodKey: string; start: string; end: string } {
  if (config.taxYear) {
    const { start, end } = taxYearBounds(config.taxYear)
    return { periodKey: String(config.taxYear), start, end }
  }
  const { periodKey, start } = currentPeriodBounds(config.period, now)
  return { periodKey, start, end: isoDay(now.toISOString())! }
}

/**
 * Whether a single line item matches any of the given (already-lowercased)
 * monitor values — either by its literal name, or by its AI-assigned
 * categoryTags. categoryTags is what makes this smarter than plain text
 * search: a "fish" signal matches a line item named "Halibut Filet" even
 * though the word "fish" never appears on the receipt, because the
 * extraction pipeline already tagged that item with ["fish", "seafood"]
 * based on what the product actually is.
 */
export function lineItemMatchesValues(item: MonitorLineItem, values: string[]): boolean {
  const name = (item.name ?? "").toLowerCase()
  const tags = (item.categoryTags ?? []).map((t) => t.toLowerCase()).filter(Boolean)
  return values.some(
    (value) => containsTerm(name, value) || tags.some((tag) => tag === value || containsTerm(tag, value) || containsTerm(value, tag)),
  )
}

const termPatterns = new Map<string, RegExp>()

/**
 * Whole-word match (allowing a plural suffix) so a term like "gas" matches
 * "gas station" but not "Las Vegas". Both arguments must be lowercase.
 */
export function containsTerm(haystack: string, term: string): boolean {
  if (!haystack || !term) return false
  let pattern = termPatterns.get(term)
  if (!pattern) {
    pattern = new RegExp(`(^|[^a-z0-9])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(s|es)?($|[^a-z0-9])`)
    termPatterns.set(term, pattern)
  }
  return pattern.test(haystack)
}

/** A chip's own keyword plus any related terms the model attached when resolving it. */
function chipNeedles(chip: SignalChip): string[] {
  const needles = new Set<string>()
  for (const raw of [chip.value, ...(chip.terms ?? [])]) {
    const needle = (raw ?? "").trim().toLowerCase()
    if (needle) needles.add(needle)
  }
  return [...needles]
}

function lowered(values: string[] | undefined): string[] {
  return (values ?? []).map((value) => value.trim().toLowerCase()).filter(Boolean)
}

/**
 * Words matched against individual line items. A "receipt" chip is decided by
 * the receipt as a whole, so only the distinctive products the model listed
 * for it apply; every other chip uses its keyword and related terms.
 */
function itemNeedles(chip: SignalChip): string[] {
  return chip.scope === "receipt" ? lowered(chip.itemTerms) : chipNeedles(chip)
}

/** A store name without case, spaces, punctuation or a leading "the", so "The Home-Depot #4021" contains "homedepot". */
function compactName(value: string): string {
  return value.toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9]/g, "")
}

/** Whether the receipt itself (not just one of its items) falls under this chip. */
function receiptMatchesChip(receipt: MonitorReceipt, chip: SignalChip): boolean {
  if (chip.kind === "tag") {
    const wanted = chip.value.trim().toLowerCase()
    return Boolean(wanted) && (receipt.tags ?? []).some((tag) => tag.trim().toLowerCase() === wanted)
  }
  if (chip.kind === "group") {
    const wanted = chip.value.trim().toLowerCase()
    return Boolean(wanted) && (receipt.group_name ?? "").trim().toLowerCase() === wanted
  }

  const vendor = (receipt.vendor_name ?? "").toLowerCase()
  const needles = chipNeedles(chip)
  if (chip.kind === "literal") {
    const compactVendor = compactName(vendor)
    return needles.some((needle) => {
      const compactNeedle = compactName(needle)
      return vendor.includes(needle) || (compactNeedle.length >= 3 && compactVendor.includes(compactNeedle))
    })
  }

  const category = (receipt.category ?? "").toLowerCase()
  const tags = (receipt.tags ?? []).map((t) => t.toLowerCase())
  if (chip.scope === "receipt") {
    const looksLikeSomethingElse = lowered(chip.avoid).some(
      (word) => containsTerm(vendor, word) || containsTerm(category, word) || tags.some((tag) => containsTerm(tag, word)),
    )
    if (looksLikeSomethingElse) return false
  }
  return needles.some(
    (needle) =>
      containsTerm(vendor, needle) ||
      (category !== "uncategorized" && containsTerm(category, needle)) ||
      tags.some((tag) => containsTerm(tag, needle)),
  )
}

/**
 * Net amount actually paid for a single line item — its pre-discount
 * `total` minus any item-specific discounts attached to it (coupons,
 * member savings, etc). Extraction always stores `total` as the price
 * BEFORE discounts and lists per-item discounts separately (see
 * RECEIPT_EXTRACTION_PROMPT's "Item-Specific Discounts" handling), so this
 * must subtract them to get what the item actually cost — the same
 * subtraction receipt-breakdown.tsx and line-items-editor.tsx already do
 * when computing a receipt's subtotal.
 */
export function netLineItemAmount(item: MonitorLineItem): number {
  const discountTotal = (item.discounts ?? []).reduce((sum, d) => sum + Math.abs(d?.amount ?? 0), 0)
  return Math.max(0, Math.abs(item.total ?? 0) - discountTotal)
}

/**
 * What was actually paid for each line, aligned with `lineItems` (null for
 * standalone discount rows). Starts from each item's own net amount, then
 * spreads standalone discount rows (an order-wide coupon, "member savings")
 * across the items in proportion to what each one cost, so the items add up
 * to what the receipt really charged for them.
 */
export function allocatedItemAmounts(lineItems: MonitorLineItem[]): (number | null)[] {
  const nets = lineItems.map((item) => (item.isDiscount ? null : netLineItemAmount(item)))
  const standalone = lineItems.reduce((sum, item) => sum + (item.isDiscount ? Math.abs(item.total ?? 0) : 0), 0)
  const base = nets.reduce<number>((sum, net) => sum + (net ?? 0), 0)
  if (standalone === 0 || base <= 0) return nets
  const kept = 1 - Math.min(1, standalone / base)
  return nets.map((net) => (net === null ? null : net * kept))
}

/**
 * What was actually paid for each line of a receipt: after item and
 * order-wide discounts (see `allocatedItemAmounts`), plus each item's share of
 * the receipt's tax and tip. Both are spread in proportion to what each item
 * cost. When the items already add up to the receipt total (tax-inclusive
 * prices), the extras are left out so they are not counted twice.
 */
export function allocatedReceiptAmounts(
  receipt: Pick<MonitorReceipt, "line_items" | "total_amount" | "tax_amount" | "tip_amount">,
): (number | null)[] {
  const amounts = allocatedItemAmounts(receipt.line_items ?? [])
  const extras = Math.abs(receipt.tax_amount ?? 0) + Math.abs(receipt.tip_amount ?? 0)
  const base = amounts.reduce<number>((sum, amount) => sum + (amount ?? 0), 0)
  if (extras === 0 || base <= 0) return amounts

  if (typeof receipt.total_amount === "number") {
    const total = Math.abs(receipt.total_amount)
    if (Math.abs(total - base) < Math.abs(total - (base + extras))) return amounts
  }

  const withExtras = 1 + extras / base
  return amounts.map((amount) => (amount === null ? null : amount * withExtras))
}

/**
 * How a signal's three fields combine on one receipt:
 *
 * - "Track" (the description) is the topic. Once resolved it is a semantic
 *   chip, so it can match a whole receipt or just some of its line items.
 * - "Only include" narrows the topic: an expense counts only where it ALSO
 *   fits one of these keywords (any one of them). With no description, these
 *   keywords are the topic themselves.
 * - "Leave out" removes spending: a receipt it names is dropped, and when it
 *   names individual items, only those items come out of the amount.
 */
type ReceiptScope = { whole: true } | { whole: false; indices: Set<number> }

const WHOLE_RECEIPT: ReceiptScope = { whole: true }

/** The "Track" description as a chip. Its terms arrive when the description is resolved. */
export function objectiveChip(config: BudgetMonitorConfig): SignalChip | null {
  const text = config.objective?.trim().toLowerCase() ?? ""
  if (!text) return null
  const saved = config.objectiveChip
  if (saved && saved.value.trim().toLowerCase() === text) return { ...saved, exclude: false }
  return { value: text, kind: "semantic" }
}

/**
 * The description only takes part once it is resolved, or when it is the only
 * thing scoping the signal. An unresolved description next to keywords would
 * otherwise match nothing and hide everything.
 */
function activeTopic(config: BudgetMonitorConfig): SignalChip | null {
  const chip = objectiveChip(config)
  if (!chip) return null
  return chip.resolved || positiveChips(config).length === 0 ? chip : null
}

/** Indices of the line items that carry an amount and match any of the (lowercase) values. */
function matchingItemIndices(receipt: MonitorReceipt, values: string[]): Set<number> {
  const found = new Set<number>()
  if (values.length === 0) return found
  const amounts = allocatedReceiptAmounts(receipt)
  ;(receipt.line_items ?? []).forEach((item, index) => {
    if (amounts[index] === null || !(item.name || (item.categoryTags?.length ?? 0) > 0)) return
    if (lineItemMatchesValues(item, values)) found.add(index)
  })
  return found
}

/** Where on the receipt any of these chips apply: the whole receipt, or specific items. */
function unionScope(receipt: MonitorReceipt, chips: SignalChip[]): ReceiptScope {
  if (chips.some((chip) => receiptMatchesChip(receipt, chip))) return WHOLE_RECEIPT
  const needles = chips.filter((chip) => chip.kind === "semantic").flatMap(itemNeedles)
  return { whole: false, indices: matchingItemIndices(receipt, needles) }
}

function intersectScopes(a: ReceiptScope, b: ReceiptScope): ReceiptScope {
  if (a.whole) return b
  if (b.whole) return a
  return { whole: false, indices: new Set([...a.indices].filter((index) => b.indices.has(index))) }
}

/** Line items a "Leave out" keyword names directly (receipt-level exclusions are handled separately). */
function excludedItemIndices(receipt: MonitorReceipt, config: BudgetMonitorConfig): Set<number> {
  const needles = excludeChips(config)
    .filter((chip) => chip.kind === "semantic")
    .flatMap(itemNeedles)
  return matchingItemIndices(receipt, needles)
}

function receiptScope(receipt: MonitorReceipt, config: BudgetMonitorConfig): ReceiptScope | null {
  if ((receipt.receipt_type ?? "expense") !== "expense") return null
  if (excludeChips(config).some((chip) => receiptMatchesChip(receipt, chip))) return null

  const topic = activeTopic(config)
  const include = positiveChips(config)
  let scope: ReceiptScope = WHOLE_RECEIPT
  if (topic) scope = intersectScopes(scope, unionScope(receipt, [topic]))
  if (include.length > 0) scope = intersectScopes(scope, unionScope(receipt, include))
  if (!scope.whole && scope.indices.size === 0) return null

  const removed = excludedItemIndices(receipt, config)
  if (removed.size === 0) return scope

  const base = scope.whole
    ? new Set(
        allocatedReceiptAmounts(receipt)
          .map((amount, index) => (amount === null ? -1 : index))
          .filter((index) => index >= 0),
      )
    : scope.indices
  const remaining = new Set([...base].filter((index) => !removed.has(index)))
  return remaining.size > 0 ? { whole: false, indices: remaining } : null
}

/** Whether a receipt belongs to a budget signal, by the rules above. Exported for the detail view. */
export function matchesBudgetReceipt(receipt: MonitorReceipt, config: BudgetMonitorConfig): boolean {
  return receiptScope(receipt, config) !== null
}

/**
 * The dollar amount of a matched receipt that should count toward a budget
 * monitor's spend. A literal chip matching the vendor, or a semantic chip
 * matching the receipt's own tags, counts the full receipt total. A
 * semantic chip that only matched via individual line items (e.g. "salmon"
 * inside a grocery receipt) counts only those line items' totals — not
 * everything else in the cart. No chips (all spending) always counts the
 * full total.
 */
export function matchedAmountForReceipt(receipt: MonitorReceipt, config: BudgetMonitorConfig): number {
  const total = receipt.total_amount ?? 0
  const scope = receiptScope(receipt, config)
  if (!scope) return 0
  if (scope.whole) return total

  // Line item amounts are magnitudes, so a refund/credit receipt (negative
  // total) carries its sign onto the matched portion.
  const amounts = allocatedReceiptAmounts(receipt)
  const sum = [...scope.indices].reduce((acc, index) => acc + (amounts[index] ?? 0), 0)
  return (total < 0 ? -1 : 1) * sum
}

export interface MatchedLineItem {
  /** Stable key for the item on its receipt, used to remember a removal. Absent on AI-judged items. */
  key?: string
  name: string
  /** Net amount paid for this item (after item-level discounts); negative on refund receipts. */
  amount: number
}

/**
 * The individual line items on a receipt that a budget signal's semantic
 * chips picked out (e.g. the "Eggs" line on a grocery receipt for an "eggs"
 * tracker). Empty when the signal has no semantic chips or nothing on the
 * receipt matched by item — vendor-level matches have no item breakdown.
 * Powers item-level price tracking.
 */
export function matchedLineItemsForReceipt(receipt: MonitorReceipt, config: BudgetMonitorConfig): MatchedLineItem[] {
  const scope = receiptScope(receipt, config)
  if (!scope) return []

  let indices: Set<number>
  if (scope.whole) {
    // A vendor or tag matched the whole receipt; still name the items the keywords point at.
    const topic = activeTopic(config)
    const chips = [...(topic ? [topic] : []), ...positiveChips(config)]
    const needles = chips.filter((chip) => chip.kind === "semantic").flatMap(itemNeedles)
    indices = matchingItemIndices(receipt, needles)
  } else {
    indices = scope.indices
  }
  if (indices.size === 0) return []

  const sign = (receipt.total_amount ?? 0) < 0 ? -1 : 1
  const items = receipt.line_items ?? []
  const amounts = allocatedReceiptAmounts(receipt)
  return [...indices]
    .sort((a, b) => a - b)
    .flatMap((index) => {
      const amount = amounts[index]
      if (amount === null || amount === undefined) return []
      const name = items[index].name?.trim() || "Item"
      return [{ key: `${index}:${normalizeItemName(name)}`, name, amount: sign * amount }]
    })
}

/** Key of the row that carries what a receipt's line items don't cover (rounding, fees). */
export const REMAINDER_KEY = "rest"

/**
 * The rows a keyword signal's expense list shows for one receipt, one per line
 * item that counts. When a vendor or tag matched the whole receipt, every line
 * item counts, so all of them are listed and any difference from the receipt
 * total goes on a remainder row. Empty when the receipt has no line items, in
 * which case the receipt itself is the row.
 */
export function expenseRowsForReceipt(receipt: MonitorReceipt, config: BudgetMonitorConfig): MatchedLineItem[] {
  const scope = receiptScope(receipt, config)
  if (!scope) return []
  if (!scope.whole) return matchedLineItemsForReceipt(receipt, config)

  const items = receipt.line_items ?? []
  const amounts = allocatedReceiptAmounts(receipt)
  const sign = (receipt.total_amount ?? 0) < 0 ? -1 : 1
  const rows = items.flatMap((item, index): MatchedLineItem[] => {
    const amount = amounts[index]
    if (amount === null || amount === undefined) return []
    const name = item.name?.trim() || "Item"
    return [{ key: `${index}:${normalizeItemName(name)}`, name, amount: sign * amount }]
  })
  if (rows.length === 0) return []

  const total = receipt.total_amount ?? 0
  const remainder = Number((total - rows.reduce((sum, row) => sum + row.amount, 0)).toFixed(2))
  if (Math.abs(remainder) >= 0.01) rows.push({ key: REMAINDER_KEY, name: "Tax & other", amount: remainder })
  return rows
}

/**
 * Receipts between `start` and `end` (inclusive, YYYY-MM-DD) that match a
 * budget monitor's scope, sorted newest first. The underlying primitive
 * behind both the recurring-period calculation below and the signal detail
 * page's adjustable time-span view — same matching rules, different date
 * bounds, so the numbers always agree with each other.
 */
export function budgetReceiptsInRange(
  config: BudgetMonitorConfig,
  receipts: MonitorReceipt[],
  start: string,
  end: string,
): MonitorReceipt[] {
  return receipts
    .filter((receipt) => {
      const date = effectiveDate(receipt)
      if (!date || date < start || date > end) return false
      return matchesBudgetReceipt(receipt, config)
    })
    .sort((a, b) => (effectiveDate(b) ?? "").localeCompare(effectiveDate(a) ?? ""))
}

/**
 * Receipts within the monitor's current period that match its scope, sorted
 * newest first. Shared by the alert-total calculation below and the monitor
 * detail view, so the numbers a user sees always agree.
 */
export function budgetPeriodReceipts(
  config: BudgetMonitorConfig,
  receipts: MonitorReceipt[],
  now: Date = new Date(),
): { periodKey: string; periodStart: string; matches: MonitorReceipt[] } {
  const { periodKey, start, end } = periodBoundsFor(config, now)
  const matches = budgetReceiptsInRange(config, receipts, start, end)
  return { periodKey, periodStart: start, matches }
}

// ---------------------------------------------------------------------------
// Objective signals (AI-judged line items)
// ---------------------------------------------------------------------------

export interface ObjectiveItem {
  /** Stable key for this item on its receipt; "" for the receipt-level row. */
  key: string
  name: string
  /** Net amount paid; negative on refund receipts. */
  amount: number
  categoryTags: string[]
  purposeTags: string[]
}

function normalizeItemName(name: string): string {
  return name.toLowerCase().replace(/\s+/g, " ").trim().slice(0, 60)
}

/**
 * The rows the AI judges for one receipt: every real line item, or a single
 * receipt-level row when the receipt has no line items. Keys include the
 * item's position so two identical lines stay separate.
 */
export function objectiveItemsForReceipt(receipt: MonitorReceipt): ObjectiveItem[] {
  const sign = (receipt.total_amount ?? 0) < 0 ? -1 : 1
  const items: ObjectiveItem[] = []
  const lineItems = receipt.line_items ?? []
  const paid = allocatedReceiptAmounts(receipt)
  lineItems.forEach((item, index) => {
    if (item.isDiscount || !item.name?.trim()) return
    // The key stays on the item's own net so saved judgments and removals survive; only the amount reflects order-wide discounts, tax and tip.
    const net = netLineItemAmount(item)
    items.push({
      key: `${index}:${normalizeItemName(item.name)}:${net.toFixed(2)}`,
      name: item.name.trim(),
      amount: sign * (paid[index] ?? net),
      categoryTags: (item.categoryTags ?? []).filter(Boolean),
      purposeTags: (item.purposeTags ?? []).filter(Boolean),
    })
  })
  if (items.length > 0) return items
  return [
    {
      key: "",
      name: receipt.vendor_name?.trim() || "Receipt",
      amount: receipt.total_amount ?? 0,
      categoryTags: [],
      purposeTags: [],
    },
  ]
}

/**
 * Every signal that says what it tracks, through Track text or Only include /
 * Leave out chips, is decided by the model one whole receipt at a time, so all
 * three inputs share one evaluation protocol. A signal with no inputs at all
 * has nothing to judge and stays on the keyword path.
 */
export function isJudgedSignal(config: BudgetMonitorConfig): boolean {
  return Boolean(config.objective?.trim()) || positiveChips(config).length > 0 || excludeChips(config).length > 0
}

/** The three fields the model reads, exactly as the user wrote them. */
export interface JudgeSpec {
  track: string
  onlyInclude: { value: string; kind: SignalChip["kind"] }[]
  leaveOut: { value: string; kind: SignalChip["kind"] }[]
}

export function judgeSpec(config: BudgetMonitorConfig): JudgeSpec {
  const describe = (chip: SignalChip) => ({ value: chip.value.trim(), kind: chip.kind })
  const byValue = (a: { value: string }, b: { value: string }) => a.value.localeCompare(b.value)
  return {
    track: config.objective?.trim() ?? "",
    onlyInclude: positiveChips(config).map(describe).sort(byValue),
    leaveOut: excludeChips(config).map(describe).sort(byValue),
  }
}

/**
 * Receipts the model should look at for a judged signal: expenses in the window
 * that pass the exact rules. Stores, tags and groups under "Leave out" drop a
 * receipt outright, and when "Only include" names nothing but stores, tags or
 * groups, a receipt must match one. Everything else is left to the model.
 */
export function judgeCandidates(
  config: BudgetMonitorConfig,
  receipts: MonitorReceipt[],
  start: string,
  end: string,
): MonitorReceipt[] {
  // Only the exact date window (which carries the tax year) is enforced in code; the model judges everything else.
  void config
  return receipts
    .filter((receipt) => {
      const date = effectiveDate(receipt)
      if (!date || date < start || date > end) return false
      return (receipt.receipt_type ?? "expense") === "expense"
    })
    .sort((a, b) => (effectiveDate(b) ?? "").localeCompare(effectiveDate(a) ?? ""))
}

/** @deprecated Prefer `judgeCandidates` — kept for callers still on the profile path. */
export function objectiveCandidates(
  config: BudgetMonitorConfig,
  receipts: MonitorReceipt[],
  start: string,
  end: string,
): MonitorReceipt[] {
  return judgeCandidates(config, receipts, start, end)
}

/** Whether a stored judgment still counts toward totals and charts. */
export function isVisibleMatch(match: Pick<SignalMatch, "verdict" | "status">): boolean {
  return match.verdict !== "no"
}

function isCountedMatch(match: Pick<SignalMatch, "verdict" | "status">): boolean {
  return isVisibleMatch(match) && match.status !== "dismissed"
}

/** Items on a receipt the AI said qualify (not "no") and the user has not dismissed. */
export function objectiveMatchedItems(receipt: MonitorReceipt, matches: SignalMatch[]): MatchedLineItem[] {
  return matches
    .filter((match) => match.receipt_id === receipt.id && isCountedMatch(match))
    .map((match) => ({ name: match.item_name, amount: match.amount }))
}

export function objectiveMatchedAmount(receipt: MonitorReceipt, matches: SignalMatch[]): number {
  return objectiveMatchedItems(receipt, matches).reduce((sum, item) => sum + item.amount, 0)
}

/** Item key of the receipt-level row a keyword signal uses to remember a removed expense. */
export const RECEIPT_LEVEL_KEY = ""

/** Marks a receipt-level row as an expense the user added to a keyword signal by hand. */
export const MANUAL_HASH = "manual"

/** Expenses the user added to a keyword signal by hand and has not removed since. */
export function manualReceiptIds(matches: SignalMatch[]): Set<string> {
  return new Set(
    matches
      .filter((match) => match.item_key === RECEIPT_LEVEL_KEY && match.input_hash === MANUAL_HASH && match.status === "confirmed")
      .map((match) => match.receipt_id),
  )
}

/** Hand-added expenses dated inside the window that the signal's keywords did not already find. */
export function manualReceiptsInRange(
  receipts: MonitorReceipt[],
  found: MonitorReceipt[],
  stored: SignalMatch[],
  start: string,
  end: string,
): MonitorReceipt[] {
  const manual = manualReceiptIds(stored)
  if (manual.size === 0) return []
  const foundIds = new Set(found.map((receipt) => receipt.id))
  return receipts.filter((receipt) => {
    if (!manual.has(receipt.id) || foundIds.has(receipt.id)) return false
    const date = effectiveDate(receipt)
    return Boolean(date) && date! >= start && date! <= end
  })
}

/** Ids of expenses the user removed from a keyword signal's list. */
export function removedReceiptIds(matches: SignalMatch[]): Set<string> {
  return new Set(
    matches.filter((match) => match.item_key === RECEIPT_LEVEL_KEY && match.status === "dismissed").map((match) => match.receipt_id),
  )
}

/** Item keys the user removed from a keyword signal, by receipt. */
export function removedItemKeys(matches: SignalMatch[]): Map<string, Set<string>> {
  const byReceipt = new Map<string, Set<string>>()
  for (const match of matches) {
    if (match.item_key === RECEIPT_LEVEL_KEY || match.status !== "dismissed") continue
    const keys = byReceipt.get(match.receipt_id) ?? new Set<string>()
    keys.add(match.item_key)
    byReceipt.set(match.receipt_id, keys)
  }
  return byReceipt
}

/**
 * Total for a keyword signal in a window: the amount each matching expense
 * contributes, minus the expenses the user removed. The keyword counterpart of
 * the AI-reviewed total, so both kinds of signal read one number.
 */
export function keywordReviewedSpent(
  config: BudgetMonitorConfig,
  receipts: MonitorReceipt[],
  start: string,
  end: string,
  stored: SignalMatch[],
): number {
  const removed = removedReceiptIds(stored)
  const removedItems = removedItemKeys(stored)
  const found = budgetReceiptsInRange(config, receipts, start, end)
  const manualTotal = manualReceiptsInRange(receipts, found, stored, start, end).reduce(
    (sum, receipt) => sum + (receipt.total_amount ?? 0),
    0,
  )
  const total = manualTotal + found
    .filter((receipt) => !removed.has(receipt.id))
    .reduce((sum, receipt) => {
      const amount = matchedAmountForReceipt(receipt, config)
      const dismissed = removedItems.get(receipt.id)
      if (!dismissed) return sum + amount
      const removedAmount = expenseRowsForReceipt(receipt, config)
        .filter((item) => item.key !== undefined && dismissed.has(item.key))
        .reduce((itemSum, item) => itemSum + item.amount, 0)
      return sum + amount - removedAmount
    }, 0)
  return Number(total.toFixed(2))
}

export interface BudgetEvaluation {
  shouldFire: boolean
  spent: number
  periodKey: string
  alreadyAlertedThisPeriod: boolean
}

/**
 * Evaluates a budget monitor against the user's full receipt set. Re-fires
 * every time a new matching expense pushes spend higher than it was at the
 * last alert — not just once per period — so going further over budget
 * (e.g. adding another fish purchase) triggers a fresh alert each time,
 * while re-saving/editing a receipt without changing the matched total
 * doesn't spam a repeat alert for the same amount.
 */
export function evaluateBudgetMonitor(
  config: BudgetMonitorConfig,
  receipts: MonitorReceipt[],
  now: Date = new Date(),
  /** The signal's total after reviews (AI-approved items, minus removed ones); computed from keywords when omitted. */
  reviewedSpent: number | null = null,
): BudgetEvaluation {
  const { periodKey, matches } = budgetPeriodReceipts(config, receipts, now)

  // Rounded to the cent before any comparison — lastAlertedAmount was
  // persisted rounded, so comparing against an unrounded re-sum here would
  // pick up floating-point dust (e.g. 45.00000000000001 > 45.00) and refire
  // an identical alert on every sweep even though nothing actually changed.
  const spent =
    reviewedSpent ?? Number(matches.reduce((sum, receipt) => sum + matchedAmountForReceipt(receipt, config), 0).toFixed(2))

  const isSamePeriodAsLastAlert = config.lastAlertedPeriod === periodKey
  const lastAlertedAmount = isSamePeriodAsLastAlert ? (config.lastAlertedAmount ?? 0) : 0
  const hasNewSpendSinceLastAlert = spent > lastAlertedAmount
  return {
    // Track-only monitors are a saved filter/view, not an alert — they never fire.
    shouldFire: !config.trackOnly && spent >= config.amount && hasNewSpendSinceLastAlert,
    spent,
    periodKey,
    alreadyAlertedThisPeriod: isSamePeriodAsLastAlert && !hasNewSpendSinceLastAlert,
  }
}

export interface DateEvaluation {
  shouldFire: boolean
  daysUntilDue: number
}

/** Evaluates a one-time or recurring date monitor (return deadlines, reminders, subscriptions). */
export function evaluateDateMonitor(config: DateMonitorConfig, now: Date = new Date()): DateEvaluation {
  const today = new Date(isoDay(now.toISOString())! + "T00:00:00Z")
  const due = new Date(config.dueDate + "T00:00:00Z")
  const daysUntilDue = Math.round((due.getTime() - today.getTime()) / 86400000)
  return {
    shouldFire: daysUntilDue <= config.reminderDaysBefore,
    daysUntilDue,
  }
}

/**
 * Advances an ISO due date (YYYY-MM-DD) forward by one recurrence cycle,
 * respecting month-end overflow (e.g. Jan 31 + monthly -> Feb 28/29).
 */
export function nextDueDate(dueDate: string, cadence: RecurrenceCadence): string {
  const [year, month, day] = dueDate.split("-").map(Number)
  const d = new Date(Date.UTC(year, month - 1, 1))
  if (cadence === "annual") {
    d.setUTCFullYear(d.getUTCFullYear() + 1)
  } else {
    d.setUTCMonth(d.getUTCMonth() + 1)
  }
  const daysInTargetMonth = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
  d.setUTCDate(Math.min(day, daysInTargetMonth))
  return isoDay(d.toISOString())!
}

// ---------------------------------------------------------------------------
// Normalized status (shared by the unified monitors list and chat cards)
// ---------------------------------------------------------------------------

function timeAgo(iso: string, now: Date): string {
  const diffMs = now.getTime() - new Date(iso).getTime()
  const days = Math.floor(diffMs / 86400000)
  if (days <= 0) return "today"
  if (days === 1) return "1 day ago"
  if (days < 7) return `${days} days ago`
  const weeks = Math.floor(days / 7)
  if (weeks === 1) return "1 week ago"
  return `${weeks} weeks ago`
}

/**
 * Produces a single normalized status summary for a monitor, combining
 * budget spend or days-until-due into the shape both the unified monitors
 * list and the assistant's chat cards render from — so status logic (and
 * copy) lives in exactly one place.
 */
export function describeMonitorStatus(
  monitor: MonitorRow,
  receipts: MonitorReceipt[] = [],
  now: Date = new Date(),
  reviewedSpent: number | null = null,
): MonitorStatusSummary {
  if (monitor.type === "budget") {
    const config = monitor.config as BudgetMonitorConfig
    const { matches } = budgetPeriodReceipts(config, receipts, now)
    // Prefer the reviewed total (keyword matches minus removed expenses, computed by the caller).
    const spent =
      reviewedSpent ?? Number(matches.reduce((sum, r) => sum + matchedAmountForReceipt(r, config), 0).toFixed(2))
    const scopeLabel = budgetScopeLabel(config)
    return {
      kind: "budget",
      scopeLabel,
      isTrackOnly: Boolean(config.trackOnly),
      isRecurring: false,
      recurrenceCadence: null,
      spent,
      amount: config.amount,
      period: config.period,
      progressPct:
        spent !== null && config.amount > 0
          ? Math.max(0, Math.min(100, Math.round((spent / config.amount) * 100)))
          : null,
      dueDate: null,
      daysUntilDue: null,
      isOverdue: false,
      lastAlertText: monitor.last_triggered_at ? `Last alerted ${timeAgo(monitor.last_triggered_at, now)}` : null,
    }
  }

  const config = monitor.config as DateMonitorConfig
  const { daysUntilDue } = evaluateDateMonitor(config, now)
  return {
    kind: "date",
    scopeLabel: config.label,
    isTrackOnly: false,
    isRecurring: Boolean(config.recurrence),
    recurrenceCadence: config.recurrence?.cadence ?? null,
    spent: null,
    amount: null,
    period: null,
    progressPct: null,
    dueDate: config.dueDate,
    daysUntilDue,
    isOverdue: daysUntilDue < 0,
    lastAlertText: monitor.last_triggered_at ? `Last alerted ${timeAgo(monitor.last_triggered_at, now)}` : null,
  }
}

/**
 * Human-readable scope phrase for a budget config's chips, meant to read
 * naturally after "on" (e.g. "You've spent $45 on {scopeLabel} this week").
 * Combines literal and semantic chips when both are present.
 */
export function budgetScopeLabel(config: BudgetMonitorConfig): string {
  const base = positiveScopeLabel(config)
  const excluded = excludeChips(config).map((c) => c.value)
  return excluded.length ? `${base}, excluding ${joinValues(excluded)}` : base
}

function positiveScopeLabel(config: BudgetMonitorConfig): string {
  const chips = positiveChips(config)
  const description = config.objective?.trim()
  if (description) {
    return chips.length === 0 ? description : `${description}, only ${joinValues(chips.map((chip) => chip.value))}`
  }
  if (chips.length === 0) return "spending"
  const literalValues = chips.filter((c) => c.kind === "literal").map((c) => c.value)
  const groupValues = chips.filter((c) => c.kind === "group").map((c) => c.value)
  // Tags read like concepts ("travel spending"), so they share the semantic phrasing.
  const semanticValues = chips.filter((c) => c.kind === "semantic" || c.kind === "tag").map((c) => c.value)

  const parts: string[] = []
  if (semanticValues.length) parts.push(`${joinValues(semanticValues)} spending`)
  if (literalValues.length) parts.push(`spending at ${joinValues(literalValues)}`)
  if (groupValues.length) parts.push(`spending in ${joinValues(groupValues)}`)
  if (parts.length === 0) return "spending"
  return parts.length === 1 ? parts[0] : joinValues(parts)
}

// ---------------------------------------------------------------------------
// Return-deadline auto-detection
// ---------------------------------------------------------------------------

/** Only auto-create a reminder if there's still meaningful time left on the clock. */
const MIN_DAYS_REMAINING_TO_BOTHER = 1

export interface DetectedReturnDeadline {
  dueDate: string
  label: string
  reminderDaysBefore: number
  vendorName: string | null
}

/**
 * Decides whether a completed expense receipt has a return deadline worth
 * reminding the user about. Requires `returnByDate` to already be set —
 * i.e. the receipt itself printed a return/exchange policy (an explicit
 * date, or a stated day window resolved to a date) during extraction (see
 * RECEIPT_EXTRACTION_PROMPT). This deliberately does NOT guess a deadline
 * from the vendor name alone; no printed policy means no monitor. Pure/no
 * I/O — callers persist it.
 */
export function detectReturnDeadline(receipt: {
  vendorName: string | null
  returnByDate: string | null
  receiptType: "expense" | "return" | string | null
}): DetectedReturnDeadline | null {
  if (receipt.receiptType === "return") return null
  if (!receipt.returnByDate) return null

  const dueDate = new Date(receipt.returnByDate + "T00:00:00Z")
  if (Number.isNaN(dueDate.getTime())) return null

  const today = new Date(isoDay(new Date().toISOString())! + "T00:00:00Z")
  const daysRemaining = Math.round((dueDate.getTime() - today.getTime()) / 86400000)
  if (daysRemaining < MIN_DAYS_REMAINING_TO_BOTHER) return null

  return {
    dueDate: isoDay(dueDate.toISOString())!,
    label: `Return window for ${receipt.vendorName ?? "purchase"}`,
    reminderDaysBefore: 3,
    vendorName: receipt.vendorName ?? null,
  }
}
