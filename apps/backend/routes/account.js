/**
 * Account management - DELETE wipes all user-scoped data + Firebase Auth user.
 * Port of v0 /api/account/delete for Firestore + Firebase Storage/Auth.
 */

const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { auth, db } = require('../config/firebase');
const { deletePrefix } = require('../utils/storage');

const router = express.Router();

/** Collections keyed by a `user_id` field. Child-ish first for tidy cleanup. */
const USER_ID_COLLECTIONS = [
  'alerts',
  'chat_sessions',
  'monitors',
  'receipts',
  'groups',
  'email_aliases',
  'phone_aliases',
  'sms_conversations',
  'identity_signals',
  'inbound_sms_events',
  'support_tickets',
];

async function deleteQueryInBatches(query) {
  let deleted = 0;
  // Firestore batch limit is 500
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const snapshot = await query.limit(400).get();
    if (snapshot.empty) break;

    const batch = db.batch();
    snapshot.docs.forEach((doc) => batch.delete(doc.ref));
    await batch.commit();
    deleted += snapshot.size;
    if (snapshot.size < 400) break;
  }
  return deleted;
}

async function deleteMonitorMatchesForUser(userId) {
  const snapshot = await db.collection('monitors').where('user_id', '==', userId).get();
  let deleted = 0;
  for (const monitor of snapshot.docs) {
    deleted += await deleteQueryInBatches(monitor.ref.collection('matches'));
  }
  return deleted;
}

async function deleteCollectionByUserId(collectionName, userId) {
  try {
    const count = await deleteQueryInBatches(
      db.collection(collectionName).where('user_id', '==', userId),
    );
    if (count > 0) {
      console.log(`[account] deleted ${count} doc(s) from ${collectionName}`);
    }
    return count;
  } catch (error) {
    console.error(`[account] failed to delete ${collectionName}:`, error.message);
    return 0;
  }
}

async function deletePhoneMappingsForUser(userId) {
  // Mappings are keyed by phone hash; find by user_id then delete.
  const snapshot = await db
    .collection('phone_number_mappings')
    .where('user_id', '==', userId)
    .get()
    .catch(() => null);

  if (!snapshot || snapshot.empty) return 0;

  const batch = db.batch();
  snapshot.docs.forEach((doc) => batch.delete(doc.ref));
  await batch.commit();
  return snapshot.size;
}

/**
 * DELETE /api/account/delete
 * Permanently deletes the authenticated user's data and Auth account.
 */
router.delete('/delete', requireAuth, async (req, res) => {
  const userId = req.user.uid;
  console.log('[account] starting deletion for user', userId);

  try {
    // 1. Receipt images / PDFs + support screenshots in Storage
    try {
      const receiptDeleted = await deletePrefix(`receipts/${userId}/`);
      const supportDeleted = await deletePrefix(`support/${userId}/`);
      console.log(
        `[account] removed ${receiptDeleted.deleted + supportDeleted.deleted} storage object(s)`,
      );
    } catch (storageError) {
      console.error('[account] storage cleanup failed:', storageError.message);
    }

    // 2. User-scoped collections. Monitor match docs live in subcollections.
    await deleteMonitorMatchesForUser(userId).catch((error) => {
      console.error('[account] match cleanup failed:', error.message);
    });
    for (const collectionName of USER_ID_COLLECTIONS) {
      await deleteCollectionByUserId(collectionName, userId);
    }

    // 3. Docs keyed by uid
    await Promise.all([
      db.collection('inbound_emails').doc(userId).delete().catch(() => {}),
      db.collection('user_settings').doc(userId).delete().catch(() => {}),
      db.collection('monitor_read_sweeps').doc(userId).delete().catch(() => {}),
    ]);

    // 4. Phone number mappings (lookup table)
    await deletePhoneMappingsForUser(userId).catch((error) => {
      console.error('[account] phone mapping cleanup failed:', error.message);
    });

    // 5. Firebase Auth user (invalidates sessions)
    try {
      await auth.deleteUser(userId);
    } catch (authError) {
      // If the user is already gone, treat as success after data wipe.
      if (authError?.code !== 'auth/user-not-found') {
        console.error('[account] failed to delete auth user:', authError.message);
        return res.status(500).json({ error: 'Failed to fully delete account' });
      }
    }

    console.log('[account] completed deletion for user', userId);
    return res.json({ success: true });
  } catch (error) {
    console.error('[account] unexpected error:', error);
    return res.status(500).json({
      error: 'Failed to delete account',
      details: error instanceof Error ? error.message : 'Unknown error',
    });
  }
});

module.exports = router;
