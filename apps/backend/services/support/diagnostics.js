/**
 * Account diagnostics snapshot for support tickets / assistant tools.
 * Reads Firestore collections used by the turbo app.
 */

const { db } = require('../../config/firebase');

const STUCK_AFTER_MS = 10 * 60 * 1000;
const RECEIPT_SAMPLE = 500;

function toIso(value) {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

async function queryDocs(collectionName, userId, opts = {}) {
  try {
    let query = db.collection(collectionName).where('user_id', '==', userId);
    if (opts.orderBy) {
      query = query.orderBy(opts.orderBy, opts.orderDir || 'desc');
    }
    if (opts.limit) query = query.limit(opts.limit);
    const snap = await query.get();
    return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
  } catch (error) {
    // Missing composite index → fall back to unordered filter.
    console.warn(`[support/diagnostics] ${collectionName} query failed:`, error.message);
    try {
      const snap = await db.collection(collectionName).where('user_id', '==', userId).get();
      let rows = snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
      if (opts.orderBy) {
        const key = opts.orderBy;
        const dir = opts.orderDir === 'asc' ? 1 : -1;
        rows.sort((a, b) => String(toIso(a[key]) || '').localeCompare(String(toIso(b[key]) || '')) * dir);
      }
      if (opts.limit) rows = rows.slice(0, opts.limit);
      return rows;
    } catch (fallbackError) {
      console.warn(`[support/diagnostics] ${collectionName} fallback failed:`, fallbackError.message);
      return [];
    }
  }
}

/** Receipts that failed, or have sat pending/processing for too long. */
async function listProblemReceipts(userId, limit = 10) {
  const data = await queryDocs('receipts', userId, {
    orderBy: 'created_at',
    orderDir: 'desc',
    limit: limit * 3,
  });

  const now = Date.now();
  return data
    .map((r) => {
      const status = r.processing_status || null;
      const createdAt = toIso(r.created_at) || '';
      const stuck =
        status !== 'failed' &&
        status !== 'completed' &&
        createdAt &&
        now - new Date(createdAt).getTime() > STUCK_AFTER_MS;
      return {
        id: r.id,
        vendor: r.vendor_name || null,
        status,
        source: r.source_type || null,
        receivedAt: createdAt,
        error: r.processing_error || r.error_message || null,
        stuck: Boolean(stuck && status !== 'failed'),
      };
    })
    .filter((r) => r.status === 'failed' || r.stuck)
    .slice(0, limit);
}

/** Compact snapshot of the signed-in user's setup and recent activity. */
async function collectDiagnostics(userId) {
  const [
    settingsDoc,
    identitySignals,
    inboundDoc,
    emailAliases,
    phoneAliases,
    receipts,
    monitors,
    alerts,
  ] = await Promise.all([
    db.collection('user_settings').doc(userId).get().catch(() => null),
    queryDocs('identity_signals', userId, { orderBy: 'created_at', orderDir: 'asc' }),
    db.collection('inbound_emails').doc(userId).get().catch(() => null),
    queryDocs('email_aliases', userId),
    queryDocs('phone_aliases', userId),
    queryDocs('receipts', userId, { orderBy: 'created_at', orderDir: 'desc', limit: RECEIPT_SAMPLE }),
    queryDocs('monitors', userId),
    queryDocs('alerts', userId, { orderBy: 'created_at', orderDir: 'desc', limit: 50 }),
  ]);

  const settings = settingsDoc?.exists ? settingsDoc.data() : null;
  const inbound = inboundDoc?.exists ? inboundDoc.data() : null;

  const now = Date.now();
  const byStatus = {};
  const lastBySource = {};
  let stuck = 0;
  for (const receipt of receipts) {
    const status = receipt.processing_status || 'unknown';
    byStatus[status] = (byStatus[status] || 0) + 1;
    const createdAt = toIso(receipt.created_at);
    if (
      status !== 'completed' &&
      status !== 'failed' &&
      createdAt &&
      now - new Date(createdAt).getTime() > STUCK_AFTER_MS
    ) {
      stuck += 1;
    }
    const source = receipt.source_type || 'unknown';
    if (!lastBySource[source] && createdAt) lastBySource[source] = createdAt;
  }

  const monitorsByStatus = {};
  for (const monitor of monitors) {
    const status = monitor.status || 'unknown';
    monitorsByStatus[status] = (monitorsByStatus[status] || 0) + 1;
  }

  const profileName = [settings?.first_name, settings?.last_name].filter(Boolean).join(' ').trim();
  const activeSignals = identitySignals.filter((s) => s.is_active !== false);
  const nameSignal =
    activeSignals.find((s) => s.signal_type === 'name')?.signal_value?.trim() || '';
  const signalCounts = {};
  for (const signal of activeSignals) {
    signalCounts[signal.signal_type] = (signalCounts[signal.signal_type] || 0) + 1;
  }

  const inboundAddresses = [];
  if (inbound?.email_address) {
    inboundAddresses.push({
      address: inbound.email_address,
      active: inbound.is_active !== false,
    });
  }

  return {
    profile: {
      fullName: nameSignal || profileName || null,
      firstName: settings?.first_name || null,
      lastName: settings?.last_name || null,
      phoneNumber: settings?.phone_number || null,
      onboardingCompleted: settings?.onboarding_completed === true,
      onboardingCompletedAt: toIso(settings?.onboarding_completed_at) || null,
      accountCreatedAt: toIso(settings?.created_at) || null,
      identitySignals: signalCounts,
    },
    forwarding: {
      inboundEmailAddresses: inboundAddresses,
      matchingEmailAddresses: emailAliases.map((a) => a.email).filter(Boolean),
      phoneNumbers: phoneAliases.map((a) => ({
        number: a.phone_number,
        verified: a.verified === true,
      })),
    },
    receipts: {
      sampleSize: receipts.length,
      sampleCapped: receipts.length >= RECEIPT_SAMPLE,
      byStatus,
      stuckCount: stuck,
      lastReceivedBySource: lastBySource,
    },
    signals: {
      total: monitors.length,
      byStatus: monitorsByStatus,
      unreadAlerts: alerts.filter((a) => !a.read).length,
      lastAlertAt: toIso(alerts[0]?.created_at) || null,
    },
  };
}

module.exports = {
  collectDiagnostics,
  listProblemReceipts,
};
