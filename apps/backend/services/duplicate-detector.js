const { db } = require('../config/firebase');
const { isReceiptDeleted } = require('../utils/receipt-trash');
const { RECEIPT_LIST_FIELDS, selectFields } = require('../utils/receipt-fields');
const {
  hashFile,
  normalizeCurrency,
  normalizeReceiptDate,
  normalizeVendor,
  scoreReceiptPair,
} = require('../utils/duplicate-detection');

const DUPLICATE_CHECK_VERSION = 1;

function createdTime(receipt) {
  const value = Date.parse(receipt?.created_at || '');
  return Number.isFinite(value) ? value : Number.MAX_SAFE_INTEGER;
}

function canonicalPair(left, right) {
  const leftTime = createdTime(left);
  const rightTime = createdTime(right);
  if (leftTime !== rightTime) return leftTime < rightTime ? [left, right] : [right, left];
  return String(left.id) < String(right.id) ? [left, right] : [right, left];
}

function normalizedFields(receipt) {
  return {
    normalized_vendor: normalizeVendor(receipt.vendor_name) || null,
    normalized_receipt_date: normalizeReceiptDate(receipt.receipt_date),
    normalized_currency: normalizeCurrency(receipt.currency),
    duplicate_check_version: DUPLICATE_CHECK_VERSION,
    duplicate_checked_at: new Date().toISOString(),
  };
}

async function listUserReceipts(userId) {
  const snapshot = await selectFields(
    db.collection('receipts').where('user_id', '==', userId),
    RECEIPT_LIST_FIELDS,
  ).get();
  return snapshot.docs
    .map((document) => ({ id: document.id, ...document.data() }))
    .filter((receipt) => !isReceiptDeleted(receipt));
}

const DUPLICATE_POINTER_FIELDS = ['duplicate_of', 'is_deleted', 'deleted_at'];

async function findReceiptsPointingAt(userId, deletedReceiptId) {
  const base = db.collection('receipts').where('user_id', '==', userId);
  let snapshot;
  try {
    snapshot = await base
      .where('duplicate_of', '==', deletedReceiptId)
      .select(...DUPLICATE_POINTER_FIELDS)
      .get();
  } catch (err) {
    console.warn('[duplicate-detector] duplicate_of query failed, falling back:', err.message);
    snapshot = await selectFields(base, RECEIPT_LIST_FIELDS).get();
  }

  return snapshot.docs
    .map((document) => ({ id: document.id, ...document.data() }))
    .filter((receipt) => receipt.duplicate_of === deletedReceiptId);
}

async function findExactFileDuplicate(userId, fileHash, excludeReceiptId = null) {
  if (!userId || !fileHash) return null;
  const receipts = await listUserReceipts(userId);
  return receipts.find((receipt) =>
    receipt.id !== excludeReceiptId &&
    receipt.file_hash === fileHash &&
    receipt.processing_status !== 'failed'
  ) || null;
}

async function detectPotentialDuplicate(receiptId, options = {}) {
  const receiptRef = db.collection('receipts').doc(receiptId);
  const snapshot = await receiptRef.get();
  if (!snapshot.exists) return { status: 'missing' };

  const receipt = { id: snapshot.id, ...snapshot.data() };
  if (!receipt.user_id || ['pending', 'processing', 'failed'].includes(receipt.processing_status)) {
    return { status: 'not-ready' };
  }
  if (receipt.duplicate_status === 'dismissed' && !options.force) {
    return { status: 'dismissed' };
  }

  const allReceipts = await listUserReceipts(receipt.user_id);
  let best = null;
  for (const candidate of allReceipts) {
    if (candidate.id === receipt.id) continue;
    if (['pending', 'processing', 'failed'].includes(candidate.processing_status)) continue;
    const result = scoreReceiptPair(receipt, candidate);
    if (!result.isPotential) continue;
    if (
      !best ||
      result.score > best.result.score ||
      (result.score === best.result.score && createdTime(candidate) < createdTime(best.candidate))
    ) best = { candidate, result };
  }

  if (!best) {
    const updates = {
      ...normalizedFields(receipt),
      duplicate_status: null,
      duplicate_of: null,
      duplicate_confidence: null,
      duplicate_score: null,
      duplicate_reason: null,
    };
    await receiptRef.update(updates);
    return { status: 'unique', score: 0 };
  }

  const [original, duplicate] = canonicalPair(receipt, best.candidate);
  const mayRecheckDismissedReceipt = options.force && duplicate.id === receipt.id;
  if (duplicate.duplicate_status === 'dismissed' && !mayRecheckDismissedReceipt) {
    await receiptRef.update(normalizedFields(receipt));
    return { status: 'dismissed', receiptId: duplicate.id };
  }

  const reason = `Might be a duplicate: ${best.result.reasons.slice(0, 3).join(', ')}.`;
  await db.collection('receipts').doc(duplicate.id).update({
    ...normalizedFields(duplicate),
    duplicate_status: 'potential',
    duplicate_of: original.id,
    duplicate_confidence: best.result.confidence,
    duplicate_score: Math.min(100, Math.round(best.result.score)),
    duplicate_reason: reason,
  });

  if (receipt.id === original.id) {
    await receiptRef.update({
      ...normalizedFields(receipt),
      duplicate_status: null,
      duplicate_of: null,
      duplicate_confidence: null,
      duplicate_score: null,
      duplicate_reason: null,
    });
  }

  return {
    status: duplicate.id === receipt.id ? 'potential' : 'matched-newer-receipt',
    receiptId: duplicate.id,
    duplicateOf: original.id,
    score: Math.min(100, Math.round(best.result.score)),
  };
}

async function detectPotentialDuplicateSafely(receiptId, options = {}) {
  try {
    return await detectPotentialDuplicate(receiptId, options);
  } catch (error) {
    console.error('[duplicate-detector] check failed', { receiptId, error: error.message });
    return { status: 'error', error: error.message };
  }
}

async function dismissPotentialDuplicate(receiptId) {
  await db.collection('receipts').doc(receiptId).update({
    duplicate_status: 'dismissed',
    duplicate_of: null,
    duplicate_confidence: null,
    duplicate_score: null,
    duplicate_reason: null,
    duplicate_checked_at: new Date().toISOString(),
  });
}

async function clearDuplicateReferences(deletedReceiptId, userId) {
  if (!deletedReceiptId || !userId) return;
  const affected = await findReceiptsPointingAt(userId, deletedReceiptId);
  await Promise.all(affected.map(async (receipt) => {
    await db.collection('receipts').doc(receipt.id).update({
      duplicate_status: null,
      duplicate_of: null,
      duplicate_confidence: null,
      duplicate_score: null,
      duplicate_reason: null,
    });
    if (isReceiptDeleted(receipt)) return;
    await detectPotentialDuplicateSafely(receipt.id, { force: true });
  }));
}

module.exports = {
  DUPLICATE_CHECK_VERSION,
  clearDuplicateReferences,
  detectPotentialDuplicate,
  detectPotentialDuplicateSafely,
  dismissPotentialDuplicate,
  findExactFileDuplicate,
  hashFile,
};
