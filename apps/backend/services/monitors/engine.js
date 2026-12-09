/**
 * Monitor Evaluation Engine
 *
 * Pure functions that decide whether a monitor should fire. No I/O here -
 * services/monitors/sweep.js wires these into the database layer.
 *
 * Semantic chips match via resolved `terms` from resolve-chips.js (one model
 * call at save / first read). Sweeps and status reads are deterministic string
 * comparisons - same pattern as v0 lib/monitors/engine.ts.
 *
 * MonitorReceipt / MonitorLineItem shapes (from v0 db.ts):
 *   MonitorLineItem: { name?, total?, isDiscount?, categoryTags?, discounts? }
 *   MonitorReceipt: {
 *     id, vendor_name, total_amount, tags, category, receipt_date, created_at,
 *     receipt_type, duplicate_status, processing_status, line_items,
 *     matched_amount?
 *   }
 */

/**
 * Reads a budget config's scope as normalized chips, migrating legacy rows
 * that stored a single `matchType` plus a flat `string[]` in `matchValues`
 * (pre-chip shape) - vendor-typed legacy values become "literal" chips,
 * tag-typed ones become "semantic" chips, "all"-typed ones become no chips.
 */
function budgetChips(config) {
  const raw = config.matchValues;
  if (!Array.isArray(raw) || raw.length === 0) return [];
  if (typeof raw[0] === 'string') {
    const kind = config.matchType === 'vendor' ? 'literal' : 'semantic';
    return raw.filter(Boolean).map((value) => ({ value, kind }));
  }
  return raw;
}

function positiveChips(config) {
  return budgetChips(config).filter((chip) => !chip.exclude && chip.value?.trim());
}

function excludeChips(config) {
  return budgetChips(config).filter((chip) => chip.exclude && chip.value?.trim());
}

function joinValues(values) {
  if (values.length <= 1) return values[0] ?? '';
  if (values.length === 2) return `${values[0]} or ${values[1]}`;
  return `${values.slice(0, -1).join(', ')}, or ${values[values.length - 1]}`;
}

function isoDay(value) {
  if (!value) return null;
  return String(value).split('T')[0];
}

function effectiveDate(receipt) {
  return isoDay(receipt.receipt_date) ?? isoDay(receipt.created_at);
}

/** Monday-start ISO week key, e.g. "2026-W32". */
function weekKey(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = (d.getUTCDay() + 6) % 7; // Monday = 0
  d.setUTCDate(d.getUTCDate() - dayNum + 3);
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week =
    1 +
    Math.round(
      ((d.getTime() - firstThursday.getTime()) / 86400000 -
        3 +
        ((firstThursday.getUTCDay() + 6) % 7)) /
        7
    );
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function yearKey(date) {
  return `${date.getFullYear()}`;
}

/** Inclusive start date (YYYY-MM-DD) for the period containing `now`. */
function currentPeriodBounds(period, now = new Date()) {
  if (period === 'weekly') {
    const start = new Date(now);
    const dayNum = (start.getDay() + 6) % 7; // Monday = 0
    start.setDate(start.getDate() - dayNum);
    return { periodKey: weekKey(now), start: isoDay(start.toISOString()) };
  }
  if (period === 'annual') {
    const start = new Date(now.getFullYear(), 0, 1);
    return { periodKey: yearKey(now), start: isoDay(start.toISOString()) };
  }
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  return { periodKey: monthKey(now), start: isoDay(start.toISOString()) };
}

function periodBoundsFor(config, now = new Date()) {
  if (config.taxYear) {
    return {
      periodKey: String(config.taxYear),
      start: `${config.taxYear}-01-01`,
      end: `${config.taxYear}-12-31`,
    };
  }
  const period = currentPeriodBounds(config.period, now);
  return { ...period, end: isoDay(now.toISOString()) };
}

function lineItemMatchesValues(item, values) {
  const name = (item.name ?? '').toLowerCase();
  const tags = (item.categoryTags ?? []).map((t) => t.toLowerCase()).filter(Boolean);
  return values.some(
    (value) =>
      containsTerm(name, value) ||
      tags.some((tag) => tag === value || containsTerm(tag, value) || containsTerm(value, tag)),
  );
}

const termPatterns = new Map();

/**
 * Whole-word match (allowing a plural suffix) so a term like "gas" matches
 * "gas station" but not "Las Vegas". Both arguments must be lowercase.
 */
function containsTerm(haystack, term) {
  if (!haystack || !term) return false;
  let pattern = termPatterns.get(term);
  if (!pattern) {
    pattern = new RegExp(
      `(^|[^a-z0-9])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(s|es)?($|[^a-z0-9])`,
    );
    termPatterns.set(term, pattern);
  }
  return pattern.test(haystack);
}

function chipNeedles(chip) {
  const needles = new Set();
  for (const raw of [chip.value, ...(chip.terms ?? [])]) {
    const needle = String(raw || '').trim().toLowerCase();
    if (needle) needles.add(needle);
  }
  return [...needles];
}

function lowered(values) {
  return (values ?? []).map((value) => String(value).trim().toLowerCase()).filter(Boolean);
}

function itemNeedles(chip) {
  return chip.scope === 'receipt' ? lowered(chip.itemTerms) : chipNeedles(chip);
}

/** A store name without case, spaces, punctuation or a leading "the". */
function compactName(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/^the\s+/, '')
    .replace(/[^a-z0-9]/g, '');
}

function receiptMatchesChip(receipt, chip) {
  if (chip.kind === 'tag') {
    const wanted = String(chip.value || '').trim().toLowerCase();
    return Boolean(wanted) && (receipt.tags || []).some((tag) => String(tag).trim().toLowerCase() === wanted);
  }
  if (chip.kind === 'group') {
    const wanted = String(chip.value || '').trim().toLowerCase();
    return Boolean(wanted) && String(receipt.group_name || '').trim().toLowerCase() === wanted;
  }

  const vendor = (receipt.vendor_name ?? '').toLowerCase();
  const needles = chipNeedles(chip);
  if (chip.kind === 'literal') {
    const compactVendor = compactName(vendor);
    return needles.some((needle) => {
      const compactNeedle = compactName(needle);
      return vendor.includes(needle) || (compactNeedle.length >= 3 && compactVendor.includes(compactNeedle));
    });
  }

  const category = (receipt.category ?? '').toLowerCase();
  const tags = (receipt.tags ?? []).map((t) => String(t).toLowerCase());
  if (chip.scope === 'receipt') {
    const looksLikeSomethingElse = lowered(chip.avoid).some(
      (word) => containsTerm(vendor, word) || containsTerm(category, word) || tags.some((tag) => containsTerm(tag, word)),
    );
    if (looksLikeSomethingElse) return false;
  }
  return needles.some(
    (needle) =>
      containsTerm(vendor, needle) ||
      (category && category !== 'uncategorized' && containsTerm(category, needle)) ||
      tags.some((tag) => containsTerm(tag, needle)),
  );
}

function netLineItemAmount(item) {
  const discountTotal = (item.discounts ?? []).reduce((sum, d) => sum + Math.abs(d?.amount ?? 0), 0);
  return Math.max(0, Math.abs(item.total ?? 0) - discountTotal);
}

function allocatedItemAmounts(lineItems) {
  const nets = lineItems.map((item) => (item.isDiscount ? null : netLineItemAmount(item)));
  const standalone = lineItems.reduce((sum, item) => sum + (item.isDiscount ? Math.abs(item.total ?? 0) : 0), 0);
  const base = nets.reduce((sum, net) => sum + (net ?? 0), 0);
  if (standalone === 0 || base <= 0) return nets;
  const kept = 1 - Math.min(1, standalone / base);
  return nets.map((net) => (net === null ? null : net * kept));
}

function allocatedReceiptAmounts(receipt) {
  const amounts = allocatedItemAmounts(receipt.line_items ?? []);
  const extras = Math.abs(receipt.tax_amount ?? 0) + Math.abs(receipt.tip_amount ?? 0);
  const base = amounts.reduce((sum, amount) => sum + (amount ?? 0), 0);
  if (extras === 0 || base <= 0) return amounts;

  if (typeof receipt.total_amount === 'number') {
    const total = Math.abs(receipt.total_amount);
    if (Math.abs(total - base) < Math.abs(total - (base + extras))) return amounts;
  }

  const withExtras = 1 + extras / base;
  return amounts.map((amount) => (amount === null ? null : amount * withExtras));
}

function objectiveChip(config) {
  const text = config.objective?.trim().toLowerCase() ?? '';
  if (!text) return null;
  const saved = config.objectiveChip;
  if (saved && String(saved.value || '').trim().toLowerCase() === text) return { ...saved, exclude: false };
  return { value: text, kind: 'semantic' };
}

function activeTopic(config) {
  const chip = objectiveChip(config);
  if (!chip) return null;
  return chip.resolved || positiveChips(config).length === 0 ? chip : null;
}

function matchingItemIndices(receipt, values) {
  const found = new Set();
  if (!values.length) return found;
  const amounts = allocatedReceiptAmounts(receipt);
  (receipt.line_items ?? []).forEach((item, index) => {
    if (amounts[index] === null || !(item.name || (item.categoryTags?.length ?? 0) > 0)) return;
    if (lineItemMatchesValues(item, values)) found.add(index);
  });
  return found;
}

const WHOLE_RECEIPT = { whole: true };

function unionScope(receipt, chips) {
  if (chips.some((chip) => receiptMatchesChip(receipt, chip))) return WHOLE_RECEIPT;
  const needles = chips.filter((chip) => chip.kind === 'semantic').flatMap(itemNeedles);
  return { whole: false, indices: matchingItemIndices(receipt, needles) };
}

function intersectScopes(a, b) {
  if (a.whole) return b;
  if (b.whole) return a;
  return { whole: false, indices: new Set([...a.indices].filter((index) => b.indices.has(index))) };
}

function excludedItemIndices(receipt, config) {
  const needles = excludeChips(config)
    .filter((chip) => chip.kind === 'semantic')
    .flatMap(itemNeedles);
  return matchingItemIndices(receipt, needles);
}

function receiptScope(receipt, config) {
  if (excludeChips(config).some((chip) => receiptMatchesChip(receipt, chip))) return null;

  const topic = activeTopic(config);
  const include = positiveChips(config);
  let scope = WHOLE_RECEIPT;
  // An unresolved objective is not a keyword filter; purpose-tag judging covers it.
  if (topic && (topic.resolved || include.length > 0)) {
    scope = intersectScopes(scope, unionScope(receipt, [topic]));
  }
  if (include.length > 0) scope = intersectScopes(scope, unionScope(receipt, include));
  if (!scope.whole && scope.indices.size === 0) return null;

  const removed = excludedItemIndices(receipt, config);
  if (removed.size === 0) return scope;

  const base = scope.whole
    ? new Set(
        allocatedReceiptAmounts(receipt)
          .map((amount, index) => (amount === null ? -1 : index))
          .filter((index) => index >= 0),
      )
    : scope.indices;
  const remaining = new Set([...base].filter((index) => !removed.has(index)));
  return remaining.size > 0 ? { whole: false, indices: remaining } : null;
}

function matchesBudgetReceipt(receipt, config) {
  return receiptScope(receipt, config) !== null;
}

function matchedAmountForReceipt(receipt, config) {
  const total = receipt.total_amount ?? 0;
  const scope = receiptScope(receipt, config);
  if (!scope) return 0;
  if (scope.whole) return total;
  const amounts = allocatedReceiptAmounts(receipt);
  const sum = [...scope.indices].reduce((acc, index) => acc + (amounts[index] ?? 0), 0);
  return (total < 0 ? -1 : 1) * sum;
}

function normalizeItemName(name) {
  return String(name || '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 60);
}

function matchedLineItemsForReceipt(receipt, config) {
  const scope = receiptScope(receipt, config);
  if (!scope) return [];

  let indices;
  if (scope.whole) {
    const topic = activeTopic(config);
    const chips = [...(topic ? [topic] : []), ...positiveChips(config)];
    const needles = chips.filter((chip) => chip.kind === 'semantic').flatMap(itemNeedles);
    indices = matchingItemIndices(receipt, needles);
  } else {
    indices = scope.indices;
  }
  if (indices.size === 0) return [];

  const sign = (receipt.total_amount ?? 0) < 0 ? -1 : 1;
  const items = receipt.line_items ?? [];
  const amounts = allocatedReceiptAmounts(receipt);
  return [...indices]
    .sort((a, b) => a - b)
    .flatMap((index) => {
      const amount = amounts[index];
      if (amount === null || amount === undefined) return [];
      const name = items[index].name?.trim() || 'Item';
      return [{ key: `${index}:${normalizeItemName(name)}`, name, amount: sign * amount }];
    });
}

const REMAINDER_KEY = 'rest';
const RECEIPT_LEVEL_KEY = '';

function expenseRowsForReceipt(receipt, config) {
  const scope = receiptScope(receipt, config);
  if (!scope) return [];
  if (!scope.whole) return matchedLineItemsForReceipt(receipt, config);

  const items = receipt.line_items ?? [];
  const amounts = allocatedReceiptAmounts(receipt);
  const sign = (receipt.total_amount ?? 0) < 0 ? -1 : 1;
  const rows = items.flatMap((item, index) => {
    const amount = amounts[index];
    if (amount === null || amount === undefined) return [];
    const name = item.name?.trim() || 'Item';
    return [{ key: `${index}:${normalizeItemName(name)}`, name, amount: sign * amount }];
  });
  if (rows.length === 0) return [];
  const total = receipt.total_amount ?? 0;
  const remainder = Number((total - rows.reduce((sum, row) => sum + row.amount, 0)).toFixed(2));
  if (Math.abs(remainder) >= 0.01) rows.push({ key: REMAINDER_KEY, name: 'Tax & other', amount: remainder });
  return rows;
}

function objectiveItemsForReceipt(receipt) {
  const sign = (receipt.total_amount ?? 0) < 0 ? -1 : 1;
  const paid = allocatedReceiptAmounts(receipt);
  const items = [];
  (receipt.line_items ?? []).forEach((item, index) => {
    if (item.isDiscount || !item.name?.trim()) return;
    const net = netLineItemAmount(item);
    items.push({
      key: `${index}:${normalizeItemName(item.name)}:${net.toFixed(2)}`,
      name: item.name.trim(),
      amount: sign * (paid[index] ?? net),
      categoryTags: (item.categoryTags ?? []).filter(Boolean),
      purposeTags: (item.purposeTags ?? []).filter(Boolean),
    });
  });
  if (items.length) return items;
  return [{
    key: '',
    name: receipt.vendor_name?.trim() || 'Receipt',
    amount: receipt.total_amount ?? 0,
    categoryTags: [],
    purposeTags: [],
  }];
}

function isVisibleMatch(match) {
  return match.verdict !== 'no';
}

function objectiveMatchedItems(receipt, matches) {
  return matches
    .filter((match) => match.receipt_id === receipt.id && isVisibleMatch(match) && match.status !== 'dismissed')
    .map((match) => ({ name: match.item_name, amount: match.amount }));
}

/**
 * Signals with Track text and/or include/exclude chips are whole-receipt judged.
 * Empty-scope budgets stay on the keyword path.
 */
function isJudgedSignal(config) {
  return Boolean(config.objective?.trim()) || positiveChips(config).length > 0 || excludeChips(config).length > 0;
}

/** The three fields the model reads, exactly as the user wrote them. */
function judgeSpec(config) {
  const describe = (chip) => ({ value: String(chip.value || '').trim(), kind: chip.kind });
  const byValue = (a, b) => a.value.localeCompare(b.value);
  return {
    track: config.objective?.trim() || '',
    onlyInclude: positiveChips(config).map(describe).sort(byValue),
    leaveOut: excludeChips(config).map(describe).sort(byValue),
  };
}

/**
 * Receipts the model should look at: expenses in the date window.
 * Everything else (stores, keywords, leave-out) is left to the model.
 */
function judgeCandidates(config, receipts, start, end) {
  void config;
  return receipts
    .filter((receipt) => {
      const date = effectiveDate(receipt);
      if (!date || date < start || date > end) return false;
      return (receipt.receipt_type || 'expense') === 'expense';
    })
    .sort((a, b) => (effectiveDate(b) || '').localeCompare(effectiveDate(a) || ''));
}

/** Marks a receipt-level row as an expense the user added by hand. */
const MANUAL_HASH = 'manual';

function manualReceiptIds(matches) {
  return new Set(
    matches
      .filter((match) => match.item_key === RECEIPT_LEVEL_KEY && match.input_hash === MANUAL_HASH && match.status === 'confirmed')
      .map((match) => match.receipt_id),
  );
}

function manualReceiptsInRange(receipts, found, stored, start, end) {
  const manual = manualReceiptIds(stored);
  if (manual.size === 0) return [];
  const foundIds = new Set(found.map((receipt) => receipt.id));
  return receipts.filter((receipt) => {
    if (!manual.has(receipt.id) || foundIds.has(receipt.id)) return false;
    const date = effectiveDate(receipt);
    return Boolean(date) && date >= start && date <= end;
  });
}

function removedReceiptIds(matches) {
  return new Set(
    matches.filter((match) => match.item_key === RECEIPT_LEVEL_KEY && match.status === 'dismissed').map((match) => match.receipt_id),
  );
}

function removedItemKeys(matches) {
  const byReceipt = new Map();
  for (const match of matches) {
    if (match.item_key === RECEIPT_LEVEL_KEY || match.status !== 'dismissed') continue;
    const keys = byReceipt.get(match.receipt_id) ?? new Set();
    keys.add(match.item_key);
    byReceipt.set(match.receipt_id, keys);
  }
  return byReceipt;
}

function keywordReviewedSpent(config, receipts, start, end, stored) {
  const removed = removedReceiptIds(stored);
  const removedItems = removedItemKeys(stored);
  const found = budgetReceiptsInRange(config, receipts, start, end);
  const manualTotal = manualReceiptsInRange(receipts, found, stored, start, end).reduce(
    (sum, receipt) => sum + (receipt.total_amount || 0),
    0,
  );
  const total = manualTotal + found
    .filter((receipt) => !removed.has(receipt.id))
    .reduce((sum, receipt) => {
      const amount = matchedAmountForReceipt(receipt, config);
      const dismissed = removedItems.get(receipt.id);
      if (!dismissed) return sum + amount;
      const removedAmount = expenseRowsForReceipt(receipt, config)
        .filter((item) => item.key !== undefined && dismissed.has(item.key))
        .reduce((itemSum, item) => itemSum + item.amount, 0);
      return sum + amount - removedAmount;
    }, 0);
  return Number(total.toFixed(2));
}

function budgetReceiptsInRange(config, receipts, start, end) {
  return receipts
    .filter((receipt) => {
      const date = effectiveDate(receipt);
      if (!date || date < start || date > end) return false;
      return matchesBudgetReceipt(receipt, config);
    })
    .sort((a, b) => (effectiveDate(b) ?? '').localeCompare(effectiveDate(a) ?? ''));
}

function budgetPeriodReceipts(config, receipts, now = new Date()) {
  const { periodKey, start, end } = periodBoundsFor(config, now);
  const matches = budgetReceiptsInRange(config, receipts, start, end);
  return { periodKey, periodStart: start, matches };
}

/**
 * Evaluates a budget monitor against the user's full receipt set. Re-fires
 * every time matching spend (expenses minus refunds) pushes higher than it
 * was at the last alert - not just once per period.
 */
function evaluateBudgetMonitor(config, receipts, now = new Date(), reviewedSpent = null) {
  const { periodKey, matches } = budgetPeriodReceipts(config, receipts, now);

  const spent = reviewedSpent ?? Number(
    matches
      .reduce((sum, receipt) => sum + matchedAmountForReceipt(receipt, config), 0)
      .toFixed(2)
  );

  const isSamePeriodAsLastAlert = config.lastAlertedPeriod === periodKey;
  const lastAlertedAmount = isSamePeriodAsLastAlert ? (config.lastAlertedAmount ?? 0) : 0;
  const hasNewSpendSinceLastAlert = spent > lastAlertedAmount;
  return {
    shouldFire: !config.trackOnly && spent >= config.amount && hasNewSpendSinceLastAlert,
    spent,
    periodKey,
    alreadyAlertedThisPeriod: isSamePeriodAsLastAlert && !hasNewSpendSinceLastAlert,
  };
}

/** Evaluates a one-time or recurring date monitor (return deadlines, reminders, subscriptions). */
function evaluateDateMonitor(config, now = new Date()) {
  const today = new Date(isoDay(now.toISOString()) + 'T00:00:00Z');
  const due = new Date(config.dueDate + 'T00:00:00Z');
  const daysUntilDue = Math.round((due.getTime() - today.getTime()) / 86400000);
  return {
    shouldFire: daysUntilDue <= config.reminderDaysBefore,
    daysUntilDue,
  };
}

/**
 * Advances an ISO due date (YYYY-MM-DD) forward by one recurrence cycle,
 * respecting month-end overflow (e.g. Jan 31 + monthly -> Feb 28/29).
 */
function nextDueDate(dueDate, cadence) {
  const [year, month, day] = dueDate.split('-').map(Number);
  const d = new Date(Date.UTC(year, month - 1, 1));
  if (cadence === 'annual') {
    d.setUTCFullYear(d.getUTCFullYear() + 1);
  } else {
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  const daysInTargetMonth = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, daysInTargetMonth));
  return isoDay(d.toISOString());
}

function timeAgo(iso, now) {
  const diffMs = now.getTime() - new Date(iso).getTime();
  const days = Math.floor(diffMs / 86400000);
  if (days <= 0) return 'today';
  if (days === 1) return '1 day ago';
  if (days < 7) return `${days} days ago`;
  const weeks = Math.floor(days / 7);
  if (weeks === 1) return '1 week ago';
  return `${weeks} weeks ago`;
}

function describeMonitorStatus(monitor, receipts = [], now = new Date(), reviewedSpent = null) {
  if (monitor.type === 'budget') {
    const config = monitor.config;
    const { matches } = budgetPeriodReceipts(config, receipts, now);
    const spent = reviewedSpent ?? Number(
      matches
        .reduce((sum, r) => sum + matchedAmountForReceipt(r, config), 0)
        .toFixed(2)
    );
    const scopeLabel = budgetScopeLabel(config);
    return {
      kind: 'budget',
      scopeLabel,
      isTrackOnly: Boolean(config.trackOnly),
      isRecurring: false,
      recurrenceCadence: null,
      spent,
      amount: config.amount,
      period: config.period,
      progressPct: config.amount > 0 ? Math.min(100, Math.round((spent / config.amount) * 100)) : null,
      dueDate: null,
      daysUntilDue: null,
      isOverdue: false,
      lastAlertText: monitor.last_triggered_at ? `Last alerted ${timeAgo(monitor.last_triggered_at, now)}` : null,
    };
  }

  const config = monitor.config;
  const { daysUntilDue } = evaluateDateMonitor(config, now);
  return {
    kind: 'date',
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
  };
}

function positiveScopeLabel(config) {
  const chips = positiveChips(config);
  const description = config.objective?.trim();
  if (description) {
    return chips.length === 0 ? description : `${description}, only ${joinValues(chips.map((chip) => chip.value))}`;
  }
  if (chips.length === 0) return 'spending';
  const literalValues = chips.filter((c) => c.kind === 'literal').map((c) => c.value);
  const groupValues = chips.filter((c) => c.kind === 'group').map((c) => c.value);
  const semanticValues = chips.filter((c) => c.kind === 'semantic' || c.kind === 'tag').map((c) => c.value);
  const parts = [];
  if (semanticValues.length) parts.push(`${joinValues(semanticValues)} spending`);
  if (literalValues.length) parts.push(`spending at ${joinValues(literalValues)}`);
  if (groupValues.length) parts.push(`spending in ${joinValues(groupValues)}`);
  if (parts.length === 0) return 'spending';
  return parts.length === 1 ? parts[0] : joinValues(parts);
}

function budgetScopeLabel(config) {
  const base = positiveScopeLabel(config);
  const excluded = excludeChips(config).map((c) => c.value);
  return excluded.length ? `${base}, excluding ${joinValues(excluded)}` : base;
}

/** Only auto-create a reminder if there's still meaningful time left on the clock. */
const MIN_DAYS_REMAINING_TO_BOTHER = 1;

/**
 * Decides whether a completed expense receipt has a return deadline worth
 * reminding the user about. Requires `returnByDate` to already be set.
 */
function detectReturnDeadline(receipt) {
  if (receipt.receiptType === 'return') return null;
  if (!receipt.returnByDate) return null;

  const dueDate = new Date(receipt.returnByDate + 'T00:00:00Z');
  if (Number.isNaN(dueDate.getTime())) return null;

  const today = new Date(isoDay(new Date().toISOString()) + 'T00:00:00Z');
  const daysRemaining = Math.round((dueDate.getTime() - today.getTime()) / 86400000);
  if (daysRemaining < MIN_DAYS_REMAINING_TO_BOTHER) return null;

  return {
    dueDate: isoDay(dueDate.toISOString()),
    label: `Return window for ${receipt.vendorName ?? 'purchase'}`,
    reminderDaysBefore: 3,
    vendorName: receipt.vendorName ?? null,
  };
}

module.exports = {
  budgetChips,
  positiveChips,
  excludeChips,
  joinValues,
  effectiveDate,
  currentPeriodBounds,
  periodBoundsFor,
  containsTerm,
  matchesBudgetReceipt,
  matchedAmountForReceipt,
  matchedLineItemsForReceipt,
  allocatedReceiptAmounts,
  objectiveItemsForReceipt,
  objectiveMatchedItems,
  expenseRowsForReceipt,
  isJudgedSignal,
  judgeSpec,
  judgeCandidates,
  RECEIPT_LEVEL_KEY,
  MANUAL_HASH,
  manualReceiptIds,
  manualReceiptsInRange,
  keywordReviewedSpent,
  budgetReceiptsInRange,
  budgetPeriodReceipts,
  evaluateBudgetMonitor,
  evaluateDateMonitor,
  nextDueDate,
  describeMonitorStatus,
  budgetScopeLabel,
  detectReturnDeadline,
};
