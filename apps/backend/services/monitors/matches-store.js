const { db } = require('../../config/firebase');

function collection(monitorId) {
  return db.collection('monitors').doc(monitorId).collection('matches');
}

async function ownedMonitor(userId, monitorId) {
  const doc = await db.collection('monitors').doc(monitorId).get();
  return doc.exists && doc.data()?.user_id === userId;
}

async function listSignalMatches(userId, monitorId) {
  if (!(await ownedMonitor(userId, monitorId))) return [];
  const snapshot = await collection(monitorId).get();
  return snapshot.docs.map((doc) => ({ id: doc.id, monitor_id: monitorId, ...doc.data() }));
}

function matchId(receiptId, itemKey) {
  return Buffer.from(`${receiptId}|${itemKey}`).toString('base64url').slice(0, 120);
}

async function upsertSignalMatches(userId, monitorId, rows) {
  if (!(await ownedMonitor(userId, monitorId))) return false;
  const now = new Date().toISOString();
  for (let start = 0; start < rows.length; start += 400) {
    const batch = db.batch();
    for (const row of rows.slice(start, start + 400)) {
      const ref = collection(monitorId).doc(matchId(row.receipt_id, row.item_key));
      const existing = await ref.get();
      const previous = existing.data() || {};
      batch.set(ref, {
        ...row,
        status: previous.status || 'pending',
        judged_at: now,
        reviewed_at: previous.reviewed_at || null,
      }, { merge: true });
    }
    await batch.commit();
  }
  return true;
}

async function updateSignalMatchStatus(userId, monitorId, target, status) {
  const rows = await listSignalMatches(userId, monitorId);
  const wanted = target.allLikely
    ? rows.filter((row) => row.verdict === 'likely' && row.status === 'pending')
    : rows.filter((row) => target.ids.includes(row.id));
  for (let start = 0; start < wanted.length; start += 400) {
    const batch = db.batch();
    wanted.slice(start, start + 400).forEach((row) => {
      batch.update(collection(monitorId).doc(row.id), {
        status,
        reviewed_at: status === 'pending' ? null : new Date().toISOString(),
      });
    });
    await batch.commit();
  }
  return true;
}

async function setReceiptReviewStatus(userId, monitorId, entries, status) {
  if (!(await ownedMonitor(userId, monitorId))) return false;
  const now = new Date().toISOString();
  for (let start = 0; start < entries.length; start += 400) {
    const batch = db.batch();
    entries.slice(start, start + 400).forEach((entry) => {
      const ref = collection(monitorId).doc(matchId(entry.receipt_id, entry.item_key));
      batch.set(ref, {
        ...entry,
        verdict: 'likely',
        reason: '',
        status,
        input_hash: 'keyword',
        judged_at: now,
        reviewed_at: status === 'pending' ? null : now,
      }, { merge: true });
    });
    await batch.commit();
  }
  return true;
}

/** Records expenses the user added by hand as confirmed matches, overriding any earlier decision. */
async function addManualMatches(userId, monitorId, entries) {
  if (!(await ownedMonitor(userId, monitorId))) return false;
  if (!entries.length) return true;
  const now = new Date().toISOString();
  for (let start = 0; start < entries.length; start += 400) {
    const batch = db.batch();
    entries.slice(start, start + 400).forEach((entry) => {
      const ref = collection(monitorId).doc(matchId(entry.receipt_id, entry.item_key));
      batch.set(ref, {
        ...entry,
        verdict: 'likely',
        reason: '',
        status: 'confirmed',
        judged_at: now,
        reviewed_at: now,
      }, { merge: true });
    });
    await batch.commit();
  }
  return true;
}

module.exports = {
  listSignalMatches,
  upsertSignalMatches,
  updateSignalMatchStatus,
  setReceiptReviewStatus,
  addManualMatches,
};
