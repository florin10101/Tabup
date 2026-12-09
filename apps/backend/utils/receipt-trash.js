/**
 * Soft-delete / recycle-bin helpers for receipts.
 * Soft-deleted receipts keep is_deleted=true and deleted_at (ISO).
 * They are permanently removed once the calendar date of deleted_at is
 * at least RETENTION_DAYS old (timestamp ignored; date-only comparison in ET).
 */

const { db, storage } = require('../config/firebase');
const { getFilePath } = require('./storage');
const fs = require('fs');

const RETENTION_DAYS = 15;
const ET_TIME_ZONE = 'America/New_York';

function isReceiptDeleted(data) {
  if (!data || typeof data !== 'object') return false;
  return data.is_deleted === true || Boolean(data.deleted_at);
}

function etDateString(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: ET_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/** Calendar days from deleted_at's ET date to today's ET date (date-only). */
function calendarDaysSinceDeleted(deletedAt, now = new Date()) {
  if (!deletedAt) return 0;
  const deleted = new Date(deletedAt);
  if (Number.isNaN(deleted.getTime())) return 0;

  const deletedDay = etDateString(deleted);
  const today = etDateString(now);
  const deletedMs = Date.parse(`${deletedDay}T00:00:00Z`);
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  if (Number.isNaN(deletedMs) || Number.isNaN(todayMs)) return 0;
  return Math.floor((todayMs - deletedMs) / (24 * 60 * 60 * 1000));
}

function shouldPermanentlyDelete(deletedAt, now = new Date()) {
  return calendarDaysSinceDeleted(deletedAt, now) >= RETENTION_DAYS;
}

function softDeleteFields(now = new Date()) {
  return {
    is_deleted: true,
    deleted_at: now.toISOString(),
  };
}

function restoreFields() {
  return {
    is_deleted: false,
    deleted_at: null,
  };
}

function isStoredReceiptFile(pathname) {
  if (!pathname || typeof pathname !== 'string') return false;
  if (pathname.startsWith('manual/') || pathname.startsWith('mileage/')) return false;
  return true;
}

async function deleteReceiptStorageSafely(pathname) {
  if (!isStoredReceiptFile(pathname)) return;

  try {
    const bucket = storage.bucket();
    if (bucket && bucket.name) {
      await bucket.file(pathname).delete({ ignoreNotFound: true });
    }
  } catch (err) {
    console.warn('[receipt-trash] storage delete failed:', err.message);
  }

  try {
    const localPath = getFilePath(pathname);
    if (localPath && fs.existsSync(localPath)) {
      fs.unlinkSync(localPath);
    }
  } catch (err) {
    console.warn('[receipt-trash] local file delete failed:', err.message);
  }
}

function becameSoftDeleted(before, after) {
  return !isReceiptDeleted(before) && isReceiptDeleted(after);
}

/**
 * Duplicate pointers and linked return-deadline signals are not needed to
 * answer the delete request. The deployed onDocumentUpdated trigger runs
 * this after is_deleted flips. Local Node has no trigger, so the API
 * schedules the same work after it responds.
 */
function isCloudRuntime() {
  return Boolean(process.env.K_SERVICE || process.env.FUNCTION_TARGET);
}

async function runSoftDeleteCleanup(uid, receiptId) {
  if (!uid || !receiptId) return;

  try {
    const { clearDuplicateReferences } = require('../services/duplicate-detector');
    await clearDuplicateReferences(receiptId, uid);
  } catch (err) {
    console.warn('[receipt-trash] clearDuplicateReferences failed:', err.message);
  }

  try {
    const { deleteMonitorsForSourceReceipt } = require('../services/monitors/store');
    await deleteMonitorsForSourceReceipt(uid, receiptId);
  } catch (err) {
    console.warn('[receipt-trash] linked monitor cleanup failed:', err.message);
  }
}

function scheduleSoftDeleteCleanup(uid, receiptId) {
  if (!uid || !receiptId || isCloudRuntime()) return;
  setImmediate(() => {
    runSoftDeleteCleanup(uid, receiptId).catch((err) => {
      console.warn('[receipt-trash] soft-delete cleanup failed:', err.message);
    });
  });
}

/**
 * Soft-delete a receipt the caller already verified ownership of.
 * Returns once the document is marked deleted. Cleanup follows separately.
 */
async function softDeleteReceiptDoc(docRef, uid, receiptId) {
  await docRef.update(softDeleteFields());
  scheduleSoftDeleteCleanup(uid, receiptId);
}

/**
 * Hard-delete a receipt document + storage. Caller supplies ownership/data.
 */
async function permanentlyDeleteReceiptDoc(docRef, uid, receiptId, data = {}) {
  await deleteReceiptStorageSafely(data.image_pathname);
  await deleteReceiptStorageSafely(data.thumbnail_pathname);

  await docRef.delete();

  try {
    const { clearDuplicateReferences } = require('../services/duplicate-detector');
    await clearDuplicateReferences(receiptId, uid);
  } catch (err) {
    console.warn('[receipt-trash] clearDuplicateReferences failed:', err.message);
  }

  try {
    const { deleteMonitorsForSourceReceipt } = require('../services/monitors/store');
    await deleteMonitorsForSourceReceipt(uid, receiptId);
  } catch (err) {
    console.warn('[receipt-trash] linked monitor cleanup failed:', err.message);
  }

  try {
    const { sweepBudgetMonitors } = require('../services/monitors/sweep');
    await sweepBudgetMonitors(uid);
  } catch (err) {
    console.warn('[receipt-trash] budget sweep failed:', err.message);
  }
}

async function restoreReceiptDoc(docRef) {
  await docRef.update(restoreFields());
}

/**
 * Purge every soft-deleted receipt whose deleted_at date is >= RETENTION_DAYS old.
 * Used by the daily scheduled Cloud Function.
 */
async function purgeExpiredDeletedReceipts(now = new Date()) {
  const snapshot = await db.collection('receipts').where('is_deleted', '==', true).get();
  let purged = 0;
  let skipped = 0;

  for (const doc of snapshot.docs) {
    const data = doc.data() || {};
    if (!shouldPermanentlyDelete(data.deleted_at, now)) {
      skipped += 1;
      continue;
    }

    await permanentlyDeleteReceiptDoc(doc.ref, data.user_id, doc.id, data);
    purged += 1;
  }

  return { purged, skipped, scanned: snapshot.size };
}

module.exports = {
  RETENTION_DAYS,
  ET_TIME_ZONE,
  isReceiptDeleted,
  etDateString,
  calendarDaysSinceDeleted,
  shouldPermanentlyDelete,
  softDeleteFields,
  restoreFields,
  becameSoftDeleted,
  runSoftDeleteCleanup,
  softDeleteReceiptDoc,
  permanentlyDeleteReceiptDoc,
  restoreReceiptDoc,
  purgeExpiredDeletedReceipts,
};
