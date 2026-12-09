/**
 * Monitors/Alerts Firestore Data Access
 *
 * Firebase Admin bypasses RLS - every function takes `userId` as the first
 * arg and always filters by user_id.
 */

const { db } = require('../../config/firebase');
const { RECEIPT_BUDGET_FIELDS, selectFields } = require('../../utils/receipt-fields');

const MONITORS = 'monitors';
const ALERTS = 'alerts';
const RECEIPTS = 'receipts';

function toIso(value) {
  if (!value) return value ?? null;
  if (typeof value === 'string') return value;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function docToRow(doc) {
  const data = doc.data() || {};
  return {
    id: doc.id,
    ...data,
    created_at: toIso(data.created_at) ?? data.created_at,
    updated_at: toIso(data.updated_at) ?? data.updated_at,
    last_triggered_at: data.last_triggered_at != null ? toIso(data.last_triggered_at) : null,
  };
}

async function listMonitors(userId, opts = {}) {
  let query = db.collection(MONITORS).where('user_id', '==', userId);

  if (opts.status) query = query.where('status', '==', opts.status);
  if (opts.type) query = query.where('type', '==', opts.type);

  const snapshot = await query.get().catch(async (err) => {
    console.warn('[monitors/store] listMonitors query failed, falling back:', err.message);
    return db.collection(MONITORS).where('user_id', '==', userId).get();
  });

  const rows = [];
  snapshot.forEach((doc) => {
    const row = docToRow(doc);
    if (opts.status && row.status !== opts.status) return;
    if (opts.type && row.type !== opts.type) return;
    rows.push(row);
  });

  rows.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  return rows;
}

async function createMonitor(userId, input) {
  const now = new Date().toISOString();
  const ref = db.collection(MONITORS).doc();
  const data = {
    user_id: userId,
    name: input.name,
    type: input.type,
    status: 'active',
    config: input.config,
    source_receipt_id: input.sourceReceiptId ?? null,
    created_by: input.createdBy ?? 'user',
    last_triggered_at: null,
    created_at: now,
    updated_at: now,
  };
  await ref.set(data);
  return { id: ref.id, ...data };
}

async function getMonitor(userId, monitorId) {
  const doc = await db.collection(MONITORS).doc(monitorId).get();
  if (!doc.exists) return null;
  const row = docToRow(doc);
  if (row.user_id !== userId) return null;
  return row;
}

async function updateMonitor(userId, monitorId, updates) {
  const ref = db.collection(MONITORS).doc(monitorId);
  const doc = await ref.get();
  if (!doc.exists) return null;
  const existing = doc.data() || {};
  if (existing.user_id !== userId) return null;

  const patch = { ...updates, updated_at: new Date().toISOString() };
  // Drop undefined keys so Firestore doesn't reject the write.
  Object.keys(patch).forEach((key) => {
    if (patch[key] === undefined) delete patch[key];
  });

  await ref.update(patch);
  const updated = await ref.get();
  return docToRow(updated);
}

async function deleteMonitor(userId, monitorId) {
  const ref = db.collection(MONITORS).doc(monitorId);
  const doc = await ref.get();
  if (!doc.exists) return false;
  if (doc.data()?.user_id !== userId) return false;
  const matches = await ref.collection('matches').get();
  for (let start = 0; start < matches.docs.length; start += 400) {
    const batch = db.batch();
    matches.docs.slice(start, start + 400).forEach((match) => batch.delete(match.ref));
    await batch.commit();
  }
  await ref.delete();
  return true;
}

/**
 * Delete monitors linked to a receipt (e.g. auto return-deadline reminders)
 * and any alerts those monitors created. Called when a receipt is deleted.
 * Returns the number of monitors removed.
 */
async function deleteMonitorsForSourceReceipt(userId, receiptId) {
  if (!userId || !receiptId) return 0;

  const snapshot = await db
    .collection(MONITORS)
    .where('user_id', '==', userId)
    .where('source_receipt_id', '==', receiptId)
    .get()
    .catch(async (err) => {
      console.warn(
        '[monitors/store] deleteMonitorsForSourceReceipt query failed, falling back:',
        err.message
      );
      const all = await db.collection(MONITORS).where('user_id', '==', userId).get();
      const docs = all.docs.filter((doc) => doc.data()?.source_receipt_id === receiptId);
      return { empty: docs.length === 0, docs };
    });

  if (snapshot.empty) return 0;

  const monitorIds = snapshot.docs.map((doc) => doc.id);
  const batchSize = 400;
  let batch = db.batch();
  let count = 0;

  for (const doc of snapshot.docs) {
    batch.delete(doc.ref);
    count += 1;
    if (count >= batchSize) {
      await batch.commit();
      batch = db.batch();
      count = 0;
    }
  }
  if (count > 0) await batch.commit();

  // Best-effort: drop alerts that belonged to the deleted monitors.
  try {
    const orphaned = [];
    for (const monitorId of monitorIds) {
      const alertsSnap = await db
        .collection(ALERTS)
        .where('user_id', '==', userId)
        .where('monitor_id', '==', monitorId)
        .get()
        .catch(async () => {
          const all = await db.collection(ALERTS).where('user_id', '==', userId).get();
          return {
            docs: all.docs.filter((doc) => doc.data()?.monitor_id === monitorId),
          };
        });
      orphaned.push(...alertsSnap.docs);
    }
    if (orphaned.length > 0) {
      let alertBatch = db.batch();
      let alertCount = 0;
      for (const doc of orphaned) {
        alertBatch.delete(doc.ref);
        alertCount += 1;
        if (alertCount >= batchSize) {
          await alertBatch.commit();
          alertBatch = db.batch();
          alertCount = 0;
        }
      }
      if (alertCount > 0) await alertBatch.commit();
    }
  } catch (err) {
    console.warn('[monitors/store] alert cleanup after receipt delete failed:', err.message);
  }

  return monitorIds.length;
}

async function createAlert(userId, input) {
  const now = new Date().toISOString();
  const ref = db.collection(ALERTS).doc();
  const data = {
    user_id: userId,
    monitor_id: input.monitorId ?? null,
    title: input.title,
    message: input.message,
    severity: input.severity ?? 'info',
    read: false,
    data: input.data ?? {},
    created_at: now,
  };
  await ref.set(data);
  return { id: ref.id, ...data };
}

async function listAlerts(userId, opts = {}) {
  const limit = opts.limit ?? 50;
  let query = db.collection(ALERTS).where('user_id', '==', userId);

  if (opts.unreadOnly) query = query.where('read', '==', false);

  const snapshot = await query
    .limit(Math.max(limit, 200))
    .get()
    .catch(async (err) => {
      console.warn('[monitors/store] listAlerts query failed, falling back:', err.message);
      return db.collection(ALERTS).where('user_id', '==', userId).get();
    });

  const rows = [];
  snapshot.forEach((doc) => {
    const row = docToRow(doc);
    if (opts.unreadOnly && row.read) return;
    rows.push(row);
  });

  rows.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  return rows.slice(0, limit);
}

async function getUnreadAlertCount(userId) {
  const snapshot = await db
    .collection(ALERTS)
    .where('user_id', '==', userId)
    .where('read', '==', false)
    .get()
    .catch(async (err) => {
      console.warn('[monitors/store] getUnreadAlertCount query failed, falling back:', err.message);
      const all = await db.collection(ALERTS).where('user_id', '==', userId).get();
      let count = 0;
      all.forEach((doc) => {
        if (doc.data()?.read === false) count += 1;
      });
      return { size: count, empty: count === 0, forEach: () => {} };
    });
  return snapshot.size;
}

async function markAlertRead(userId, alertId) {
  const ref = db.collection(ALERTS).doc(alertId);
  const doc = await ref.get();
  if (!doc.exists) return false;
  if (doc.data()?.user_id !== userId) return false;
  await ref.update({ read: true });
  return true;
}

async function markAllAlertsRead(userId) {
  const snapshot = await db
    .collection(ALERTS)
    .where('user_id', '==', userId)
    .where('read', '==', false)
    .get()
    .catch(async () => db.collection(ALERTS).where('user_id', '==', userId).get());

  if (snapshot.empty) return true;

  const batchSize = 400;
  let batch = db.batch();
  let count = 0;

  for (const doc of snapshot.docs) {
    if (doc.data()?.read === true) continue;
    batch.update(doc.ref, { read: true });
    count += 1;
    if (count >= batchSize) {
      await batch.commit();
      batch = db.batch();
      count = 0;
    }
  }
  if (count > 0) await batch.commit();
  return true;
}

/**
 * Minimal receipt shape the monitor engine needs.
 * Filters out duplicates and failed processing.
 */
function budgetReceiptsQuery(userId) {
  return selectFields(
    db.collection(RECEIPTS).where('user_id', '==', userId),
    RECEIPT_BUDGET_FIELDS,
  );
}

async function listReceiptsForBudgetCheck(userId) {
  const snapshot = await budgetReceiptsQuery(userId)
    .orderBy('created_at', 'desc')
    .limit(2000)
    .get()
    .catch(async (err) => {
      console.warn('[monitors/store] listReceipts ordered query failed, falling back:', err.message);
      return budgetReceiptsQuery(userId).limit(2000).get();
    });

  const rows = [];
  const { isReceiptDeleted } = require('../../utils/receipt-trash');
  snapshot.forEach((doc) => {
    const data = doc.data() || {};
    if (isReceiptDeleted(data)) return;
    if (data.duplicate_status === 'duplicate') return;
    if (data.processing_status === 'failed') return;
    rows.push({
      id: doc.id,
      vendor_name: data.vendor_name ?? null,
      total_amount: data.total_amount ?? null,
      tags: data.tags ?? null,
      category: data.category ?? null,
      group_id: data.group_id ?? null,
      group_name: data.group_name ?? null,
      notes: data.notes ?? null,
      tax_amount: data.tax_amount ?? null,
      tip_amount: data.tip_amount ?? null,
      receipt_date: data.receipt_date ?? null,
      created_at: toIso(data.created_at) ?? data.created_at,
      receipt_type: data.receipt_type ?? null,
      duplicate_status: data.duplicate_status ?? null,
      processing_status: data.processing_status ?? null,
      line_items: data.line_items ?? null,
    });
  });

  rows.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  return rows;
}

async function updateReceiptLineItems(userId, receiptId, lineItems) {
  const ref = db.collection(RECEIPTS).doc(receiptId);
  const doc = await ref.get();
  if (!doc.exists || doc.data()?.user_id !== userId) return false;
  await ref.update({ line_items: lineItems });
  return true;
}

module.exports = {
  listMonitors,
  createMonitor,
  getMonitor,
  updateMonitor,
  deleteMonitor,
  deleteMonitorsForSourceReceipt,
  createAlert,
  listAlerts,
  getUnreadAlertCount,
  markAlertRead,
  markAllAlertsRead,
  listReceiptsForBudgetCheck,
  updateReceiptLineItems,
};
