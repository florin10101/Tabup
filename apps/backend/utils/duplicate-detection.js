const crypto = require('crypto');

const DUPLICATE_THRESHOLD = 75;
const HIGH_CONFIDENCE_THRESHOLD = 85;
const PLACEHOLDER_VENDORS = new Set([
  'email expense',
  'manual entry',
  'mileage reimbursement',
  'scanned receipt',
  'sms expense',
  'unknown',
  'unknown vendor',
]);

function normalizeText(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeVendor(value) {
  const normalized = normalizeText(value)
    .replace(/\b(incorporated|corporation|company|limited|private|inc|corp|co|ltd|llc|pvt)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return PLACEHOLDER_VENDORS.has(normalized) ? '' : normalized;
}

function normalizeCurrency(value) {
  const currency = String(value || '').trim().toUpperCase();
  return /^[A-Z]{3}$/.test(currency) ? currency : null;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function toIsoDate(year, month, day) {
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  ) {
    return null;
  }
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

/**
 * Normalize a date string to YYYY-MM-DD.
 * Accepts ISO dates and common US printed forms (MM/DD/YYYY, MM/DD/YY).
 */
function normalizeReceiptDate(value) {
  if (!value) return null;
  const raw = String(value).trim();

  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return toIsoDate(iso[1], iso[2], iso[3]);

  // US slash dates commonly printed on receipts, e.g. 01/12/2027 or
  // "POLICY EXPIRES ON: 01/12/2027" when the model echoes the label.
  const us = raw.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2}|\d{4})\b/);
  if (us) {
    let year = Number(us[3]);
    if (year < 100) {
      // Two-digit years: 00-69 → 2000s, 70-99 → 1900s (covers receipt horizons).
      year += year >= 70 ? 1900 : 2000;
    }
    return toIsoDate(year, us[1], us[2]);
  }

  return null;
}

function dateDistanceDays(left, right) {
  const a = normalizeReceiptDate(left);
  const b = normalizeReceiptDate(right);
  if (!a || !b) return null;
  return Math.round(Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000);
}

function tokenize(value) {
  return new Set(normalizeText(value).split(' ').filter((token) => token.length > 1));
}

function jaccardSimilarity(left, right) {
  const a = tokenize(left);
  const b = tokenize(right);
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) if (b.has(token)) intersection += 1;
  return intersection / (a.size + b.size - intersection);
}

function bigrams(value) {
  const normalized = normalizeText(value).replace(/ /g, '');
  if (normalized.length < 2) return normalized ? [normalized] : [];
  const result = [];
  for (let index = 0; index < normalized.length - 1; index += 1) {
    result.push(normalized.slice(index, index + 2));
  }
  return result;
}

function diceSimilarity(left, right) {
  const a = bigrams(left);
  const b = bigrams(right);
  if (a.length === 0 || b.length === 0) return 0;
  const counts = new Map();
  for (const gram of a) counts.set(gram, (counts.get(gram) || 0) + 1);
  let matches = 0;
  for (const gram of b) {
    const count = counts.get(gram) || 0;
    if (count > 0) {
      matches += 1;
      counts.set(gram, count - 1);
    }
  }
  return (2 * matches) / (a.length + b.length);
}

function textSimilarity(left, right) {
  const a = normalizeText(left);
  const b = normalizeText(right);
  if (!a || !b) return 0;
  if (a === b) return 1;
  return Math.max(jaccardSimilarity(a, b), diceSimilarity(a, b));
}

function usableItemNames(receipt) {
  return (Array.isArray(receipt?.line_items) ? receipt.line_items : [])
    .map((item) => normalizeText(item?.name))
    .filter((name) => name && !/^(item|unknown|grocery item)\s*\d*$/.test(name));
}

function lineItemSimilarity(left, right) {
  const a = usableItemNames(left);
  const b = usableItemNames(right);
  if (a.length === 0 || b.length === 0) return 0;

  const available = new Set(b.map((_, index) => index));
  let total = 0;
  for (const name of a) {
    let bestIndex = -1;
    let bestScore = 0;
    for (const index of available) {
      const score = textSimilarity(name, b[index]);
      if (score > bestScore) {
        bestScore = score;
        bestIndex = index;
      }
    }
    if (bestIndex >= 0 && bestScore >= 0.55) {
      total += bestScore;
      available.delete(bestIndex);
    }
  }
  return total / Math.max(a.length, b.length);
}

function isMileageReceipt(receipt) {
  return receipt?.source === 'mileage' ||
    (Array.isArray(receipt?.tags) && receipt.tags.includes('Mileage Entry'));
}

function hashFile(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function amountScore(left, right) {
  const a = Number(left?.total_amount);
  const b = Number(right?.total_amount);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return { score: 0, matched: false };
  const difference = Math.abs(a - b);
  if (difference <= 0.01) return { score: 35, matched: true, label: 'same total amount' };
  const denominator = Math.max(Math.abs(a), Math.abs(b), 1);
  const ratio = difference / denominator;
  if (ratio <= 0.005) return { score: 25, matched: true, label: 'nearly identical total amount' };
  if (ratio <= 0.02) return { score: 10, matched: false, label: 'similar total amount' };
  return { score: 0, matched: false };
}

function scoreMileagePair(left, right) {
  const amount = amountScore(left, right);
  const days = dateDistanceDays(left.receipt_date, right.receipt_date);
  const notes = textSimilarity(left.notes, right.notes);
  let score = amount.score;
  const reasons = amount.label ? [amount.label] : [];

  if (days === 0) {
    score += 30;
    reasons.push('same mileage date');
  }
  if (notes >= 0.9) {
    score += 35;
    reasons.push('same trip details');
  } else if (notes >= 0.72) {
    score += 25;
    reasons.push('very similar trip details');
  }

  return { score, reasons, amountMatched: amount.matched };
}

function scoreReceiptPair(left, right) {
  if (!left || !right) return { score: 0, isPotential: false, reasons: [] };
  if (isMileageReceipt(left) !== isMileageReceipt(right)) {
    return { score: 0, isPotential: false, reasons: [] };
  }

  if (left.file_hash && right.file_hash && left.file_hash === right.file_hash) {
    return {
      score: 100,
      isPotential: true,
      confidence: 'high',
      reasons: ['identical receipt file'],
    };
  }

  const leftReference = normalizeText(left.receipt_number);
  const rightReference = normalizeText(right.receipt_number);
  if (leftReference && rightReference && leftReference === rightReference) {
    return {
      score: 100,
      isPotential: true,
      confidence: 'high',
      reasons: ['same receipt or invoice number'],
    };
  }

  const leftCurrency = normalizeCurrency(left.currency);
  const rightCurrency = normalizeCurrency(right.currency);
  if (leftCurrency && rightCurrency && leftCurrency !== rightCurrency) {
    return { score: 0, isPotential: false, reasons: ['different currencies'] };
  }

  if (isMileageReceipt(left)) {
    const mileage = scoreMileagePair(left, right);
    return {
      ...mileage,
      isPotential: mileage.score >= DUPLICATE_THRESHOLD && mileage.amountMatched,
      confidence: mileage.score >= HIGH_CONFIDENCE_THRESHOLD ? 'high' : 'medium',
    };
  }

  const amount = amountScore(left, right);
  let score = amount.score;
  const reasons = amount.label ? [amount.label] : [];

  const days = dateDistanceDays(left.receipt_date, right.receipt_date);
  if (days === 0) {
    score += 25;
    reasons.push('same expense date');
  } else if (days === 1) {
    score += 18;
    reasons.push('expense dates are one day apart');
  } else if (days != null && days <= 3) {
    score += 10;
    reasons.push('expense dates are within three days');
  }

  const leftVendor = normalizeVendor(left.vendor_name);
  const rightVendor = normalizeVendor(right.vendor_name);
  const vendor = textSimilarity(leftVendor, rightVendor);
  if (vendor >= 0.9) {
    score += 25;
    reasons.push('same vendor');
  } else if (vendor >= 0.75) {
    score += 18;
    reasons.push('very similar vendor');
  } else if (vendor >= 0.6) {
    score += 10;
    reasons.push('similar vendor');
  }

  const items = lineItemSimilarity(left, right);
  if (items >= 0.8) {
    score += 15;
    reasons.push('same line items');
  } else if (items >= 0.6) {
    score += 10;
    reasons.push('very similar line items');
  } else if (items >= 0.4) {
    score += 5;
    reasons.push('some matching line items');
  }

  const isPotential = score >= DUPLICATE_THRESHOLD && amount.matched;
  return {
    score,
    isPotential,
    confidence: score >= HIGH_CONFIDENCE_THRESHOLD ? 'high' : 'medium',
    reasons,
  };
}

module.exports = {
  DUPLICATE_THRESHOLD,
  dateDistanceDays,
  hashFile,
  isMileageReceipt,
  lineItemSimilarity,
  normalizeCurrency,
  normalizeReceiptDate,
  normalizeText,
  normalizeVendor,
  scoreReceiptPair,
  textSimilarity,
};
