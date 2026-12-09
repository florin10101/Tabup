/**
 * Per-request receipt store for the assistant.
 * Loads the caller's receipts once from Firestore and filters in memory
 * (mirrors the v0 ReceiptStore, without Supabase/RLS).
 */

const { db } = require('../../config/firebase');
const { filterReceipts, effectiveDate, lineItemNames } = require('./search-filter');
const { allocatedReceiptAmounts } = require('../monitors/engine');

const MAX_RECEIPTS = 2000;
const MAX_RESULT_ROWS = 60;
/** Max receipts summarizeSpend renders in its table. */
const MAX_DISPLAY_ROWS = 50;

function netLineItemAmount(item) {
  const discountTotal = (item.discounts ?? []).reduce((sum, discount) => sum + Math.abs(discount?.amount ?? 0), 0);
  return Math.max(0, Math.abs(item.total ?? 0) - discountTotal);
}

function toCompactReceipt(receipt, groupNames) {
  const items = lineItemNames(receipt);
  return {
    id: receipt.id,
    vendor: receipt.vendor_name || 'Unknown vendor',
    date: effectiveDate(receipt),
    total: receipt.total_amount ?? 0,
    type: receipt.receipt_type === 'return' ? 'return' : 'expense',
    tags: receipt.tags ?? [],
    group: receipt.group_id ? groupNames.get(receipt.group_id) ?? null : null,
    notes: receipt.notes ?? null,
    itemCount: items.length,
    sampleItems: items.slice(0, 8),
    hasFile: Boolean(
      receipt.image_pathname &&
        !receipt.image_pathname.startsWith('manual/') &&
        !receipt.image_pathname.startsWith('mileage/')
    ),
  };
}

function toDetailedReceipt(receipt, groupNames) {
  const allocated = allocatedReceiptAmounts(receipt);
  return {
    ...toCompactReceipt(receipt, groupNames),
    subtotal: receipt.subtotal ?? null,
    tax: receipt.tax_amount ?? null,
    taxLines: (Array.isArray(receipt.tax_lines) ? receipt.tax_lines : [])
      .filter((line) => line && typeof line.amount === 'number')
      .map((line, index) => ({
        name: typeof line.name === 'string' && line.name.trim() ? line.name.trim() : `Tax ${index + 1}`,
        amount: line.amount,
      })),
    tip: receipt.tip_amount ?? null,
    lineItems: (Array.isArray(receipt.line_items) ? receipt.line_items : []).map((item, index) => ({
      name: item?.name || 'Unnamed item',
      quantity: item?.quantity ?? null,
      unit: item?.quantityUnit ?? null,
      unitPrice: item?.unitPrice ?? null,
      total: item?.total ?? null,
      netTotal: item?.isDiscount || typeof item?.total !== 'number'
        ? (item?.total ?? null)
        : (allocated[index] ?? netLineItemAmount(item)),
      isDiscount: Boolean(item?.isDiscount),
      discounts: Array.isArray(item?.discounts)
        ? item.discounts
            .filter((d) => d && typeof d.amount === 'number')
            .map((d) => ({ name: d?.name || 'Discount', amount: d.amount }))
        : [],
    })),
  };
}

function createReceiptStore(userId) {
  let receiptsPromise = null;
  let groupsPromise = null;

  async function getReceipts() {
    if (!receiptsPromise) {
      receiptsPromise = (async () => {
        const snapshot = await db
          .collection('receipts')
          .where('user_id', '==', userId)
          .orderBy('created_at', 'desc')
          .limit(MAX_RECEIPTS)
          .get()
          .catch(async (err) => {
            // Fallback when created_at index is missing: fetch without order.
            console.warn('[assistant/store] ordered query failed, falling back:', err.message);
            return db.collection('receipts').where('user_id', '==', userId).limit(MAX_RECEIPTS).get();
          });

        const rows = [];
        snapshot.forEach((doc) => {
          const data = doc.data() || {};
          rows.push({ id: doc.id, ...data });
        });

        rows.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));

        const { isReceiptDeleted } = require('../../utils/receipt-trash');
        return rows.filter(
          (row) =>
            !isReceiptDeleted(row) &&
            row.duplicate_status !== 'duplicate' &&
            row.processing_status !== 'failed'
        );
      })();
    }
    return receiptsPromise;
  }

  async function getGroups() {
    if (!groupsPromise) {
      groupsPromise = (async () => {
        const snapshot = await db.collection('groups').where('user_id', '==', userId).get();
        const groups = [];
        snapshot.forEach((doc) => {
          const data = doc.data() || {};
          groups.push({
            id: doc.id,
            name: data.name || '',
            color: data.color || null,
          });
        });
        groups.sort((a, b) => a.name.localeCompare(b.name));
        return groups;
      })().catch((err) => {
        console.warn('[assistant/store] groups load failed:', err.message);
        return [];
      });
    }
    return groupsPromise;
  }

  async function getGroupNames() {
    const groups = await getGroups();
    return new Map(groups.map((group) => [group.id, group.name]));
  }

  async function search(filters = {}) {
    // Keyword / structured filter only - same as v0. Nested LLM semantic
    // matching used to fire an extra OpenAI call (full receipt catalog) on
    // every query and dominated assistant token usage.
    const [receipts, groups] = await Promise.all([getReceipts(), getGroups()]);
    return filterReceipts(receipts, groups, filters);
  }

  async function getProfile() {
    const [receipts, groups] = await Promise.all([getReceipts(), getGroups()]);
    const dates = receipts
      .map(effectiveDate)
      .filter((d) => Boolean(d))
      .sort();

    const vendorTotals = new Map();
    const vendorTagCounts = new Map();
    const tagCounts = new Map();
    let totalSpend = 0;

    for (const receipt of receipts) {
      const amount = receipt.total_amount ?? 0;
      totalSpend += amount;
      const vendor = receipt.vendor_name?.trim();
      if (vendor) vendorTotals.set(vendor, (vendorTotals.get(vendor) ?? 0) + Math.abs(amount));
      for (const tag of receipt.tags ?? []) {
        const clean = String(tag).trim();
        if (!clean) continue;
        tagCounts.set(clean, (tagCounts.get(clean) ?? 0) + 1);
        if (vendor) {
          const counts = vendorTagCounts.get(vendor) ?? new Map();
          counts.set(clean, (counts.get(clean) ?? 0) + 1);
          vendorTagCounts.set(vendor, counts);
        }
      }
    }

    // "Kroger [Groceries]" lets the model map a category to vendors and tags
    // straight from the prompt, without an exploratory search step.
    const labelVendor = (vendor) => {
      const topTags = [...(vendorTagCounts.get(vendor) ?? new Map()).entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([tag]) => tag);
      return topTags.length ? `${vendor} [${topTags.join(', ')}]` : vendor;
    };

    return {
      receiptCount: receipts.length,
      earliestDate: dates[0] ?? null,
      latestDate: dates[dates.length - 1] ?? null,
      totalSpend: Number(totalSpend.toFixed(2)),
      topVendors: [...vendorTotals.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 40)
        .map(([vendor]) => labelVendor(vendor)),
      allTags: [...tagCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 40)
        .map(([tag]) => tag),
      groups: groups.map((group) => group.name),
      today: new Date().toISOString().split('T')[0],
    };
  }

  async function getByIds(ids) {
    const wanted = Array.isArray(ids) ? ids.filter(Boolean) : [];
    if (wanted.length === 0) return [];

    const receipts = await getReceipts();
    const byId = new Map(receipts.map((receipt) => [receipt.id, receipt]));
    const found = [];
    const missing = [];

    for (const id of wanted) {
      if (byId.has(id)) found.push(byId.get(id));
      else missing.push(id);
    }

    // Direct fetch for ids not in the recent-2000 cache (e.g. older receipt
    // the user still has open on the detail page).
    if (missing.length > 0) {
      const snaps = await Promise.all(
        missing.map((id) => db.collection('receipts').doc(id).get().catch(() => null))
      );
      for (const snap of snaps) {
        if (!snap || !snap.exists) continue;
        const data = snap.data() || {};
        if (data.user_id !== userId) continue;
        if (data.duplicate_status === 'duplicate' || data.processing_status === 'failed') continue;
        found.push({ id: snap.id, ...data });
      }
    }

    const order = new Map(wanted.map((id, index) => [id, index]));
    return found.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  }

  /** Invalidate cache after write tools mutate data in this request. */
  function invalidate() {
    receiptsPromise = null;
    groupsPromise = null;
  }

  return {
    getReceipts,
    getGroups,
    getGroupNames,
    search,
    getProfile,
    getByIds,
    invalidate,
  };
}

module.exports = {
  MAX_RECEIPTS,
  MAX_RESULT_ROWS,
  MAX_DISPLAY_ROWS,
  effectiveDate,
  toCompactReceipt,
  toDetailedReceipt,
  createReceiptStore,
};
