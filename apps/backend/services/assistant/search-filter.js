/**
 * Pure in-memory search used by unit tests and the assistant receipt store.
 * Aligned with v0's ReceiptStore.search (matchMode + mileage aliases).
 */

function normalize(value) {
  return String(value || '')
    .trim()
    .toLowerCase();
}

function lineItemNames(receipt) {
  if (!Array.isArray(receipt.line_items)) return [];
  return receipt.line_items
    .map((item) => (typeof item?.name === 'string' ? item.name : ''))
    .filter((name) => name.length > 0);
}

function effectiveDate(receipt) {
  const day = (value) => (value ? String(value).split('T')[0] : null);
  return day(receipt.receipt_date) ?? day(receipt.created_at);
}

/** Words that should also surface driving reimbursements, which are stored
 * with the tag "Mileage Entry" and an address-pair vendor name. */
const MILEAGE_ALIASES = new Set([
  'travel',
  'traveling',
  'transportation',
  'transport',
  'driving',
  'trip',
  'trips',
  'car',
]);

function withMileageAlias(terms) {
  const hasAlias = terms.some((term) => MILEAGE_ALIASES.has(term));
  return hasAlias && !terms.includes('mileage') ? [...terms, 'mileage'] : terms;
}

function filterReceipts(receipts, groups, filters = {}) {
  const type = filters.receiptType ?? 'expense';
  const query = filters.query ? normalize(filters.query) : null;
  const queryTerms = withMileageAlias(query ? query.split(/\s+/).filter((term) => term.length > 1) : []);
  const wantedTags = withMileageAlias((filters.tags ?? []).map(normalize).filter(Boolean));
  const wantedVendors = (filters.vendors ?? []).map(normalize).filter(Boolean);
  const wantedGroupIds = filters.group
    ? groups
        .filter((group) => normalize(group.name).includes(normalize(filters.group)))
        .map((g) => g.id)
    : null;

  return receipts.filter((receipt) => {
    if (type !== 'all') {
      const receiptType = receipt.receipt_type === 'return' ? 'return' : 'expense';
      if (receiptType !== type) return false;
    }

    const date = effectiveDate(receipt);
    if (filters.dateFrom && (!date || date < filters.dateFrom)) return false;
    if (filters.dateTo && (!date || date > filters.dateTo)) return false;

    const amount = Math.abs(receipt.total_amount ?? 0);
    if (typeof filters.minAmount === 'number' && amount < filters.minAmount) return false;
    if (typeof filters.maxAmount === 'number' && amount > filters.maxAmount) return false;

    if (wantedGroupIds && (!receipt.group_id || !wantedGroupIds.includes(receipt.group_id))) {
      return false;
    }

    const vendor = normalize(receipt.vendor_name ?? '');
    const tags = (receipt.tags ?? []).map(normalize);
    const criteria = [];

    if (wantedVendors.length > 0) {
      criteria.push(
        wantedVendors.some((v) => vendor.includes(v) || (vendor.length > 0 && v.includes(vendor)))
      );
    }

    if (wantedTags.length > 0) {
      criteria.push(wantedTags.some((wanted) => tags.some((tag) => tag.includes(wanted))));
    }

    if (queryTerms.length > 0) {
      const haystack = [
        vendor,
        normalize(receipt.notes ?? ''),
        tags.join(' '),
        lineItemNames(receipt).map(normalize).join(' '),
      ].join(' \u0000 ');
      // Any term matching is enough - receipts are terse and users phrase
      // questions loosely ("paint", "blue paint", "wall paint").
      criteria.push(queryTerms.some((term) => haystack.includes(term)));
    }

    if (criteria.length === 0) return true;
    // "any" lets a category like groceries be defined as tag OR vendor OR
    // keyword in a single call, instead of several calls the model can't add up.
    return filters.matchMode === 'any' ? criteria.some(Boolean) : criteria.every(Boolean);
  });
}

module.exports = {
  filterReceipts,
  effectiveDate,
  lineItemNames,
  withMileageAlias,
};
