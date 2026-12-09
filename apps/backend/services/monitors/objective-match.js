const { createHash } = require('node:crypto');
const { containsTerm, objectiveItemsForReceipt } = require('./engine');

function firstTerm(profile, values) {
  return profile.terms.find((term) => values.some((value) => containsTerm(value, term))) || null;
}

function receiptContext(receipt) {
  return [receipt.vendor_name, receipt.category, ...(receipt.tags || [])]
    .filter(Boolean)
    .map((value) => String(value).toLowerCase());
}

function matchReceipt(profile, receipt) {
  const matches = [];
  const unclear = [];
  const context = receiptContext(receipt);
  const vendor = receipt.vendor_name?.trim() || '';
  const vendorHit = vendor && (profile.vendors || []).some((name) => containsTerm(vendor.toLowerCase(), name));

  for (const item of objectiveItemsForReceipt(receipt)) {
    const tag = item.purposeTags.find((value) => profile.tags.includes(value));
    const term = firstTerm(profile, [item.name.toLowerCase(), ...item.categoryTags.map((value) => value.toLowerCase())]);
    if (tag) {
      const parts = [`Tagged ${tag}`];
      if (term) parts.push(`mentions "${term}"`);
      if (vendorHit) parts.push(`bought at ${vendor}`);
      matches.push({ item, verdict: 'likely', reason: parts.join('; ') });
    } else if (term) {
      matches.push({
        item,
        verdict: vendorHit ? 'likely' : 'maybe',
        reason: vendorHit ? `Mentions "${term}"; bought at ${vendor}` : `Mentions "${term}"`,
      });
    } else if (!item.purposeTags.some((value) => value && value !== 'other')) {
      const contextHit = firstTerm(profile, context);
      if (vendorHit) matches.push({ item, verdict: 'maybe', reason: `Bought at ${vendor}` });
      else if (contextHit) matches.push({ item, verdict: 'maybe', reason: `Receipt mentions "${contextHit}"` });
      else unclear.push(item);
    }
  }
  return { matches, unclear };
}

function instantHash(profile, receipt) {
  return createHash('sha256').update(JSON.stringify({
    tags: [...(profile.tags || [])].sort(),
    terms: [...(profile.terms || [])].sort(),
    vendors: [...(profile.vendors || [])].sort(),
    vendor: receipt.vendor_name || '',
    category: receipt.category || '',
    receiptTags: receipt.tags || [],
    items: objectiveItemsForReceipt(receipt).map((item) => [item.key, item.purposeTags, item.categoryTags]),
  })).digest('hex').slice(0, 32);
}

module.exports = { objectiveItemsForReceipt, matchReceipt, instantHash };
