const express = require('express');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { auth, db } = require('../config/firebase');
const { setUserDisabled } = require('../services/admin-user-actions');
const { assignUserPlan, cancelUserSubscription } = require('../services/admin-subscriptions');
const { listAdminUsers } = require('../services/admin-users');
const { countReceiptSources } = require('../utils/receipt-source-breakdown');
const { estimateOpenAiCost, summarizeOpenAiCost } = require('../utils/openai-cost');
const { filterAndPageAiEvents } = require('../utils/admin-ai-events');
const { listUserActivity } = require('../services/admin-activity');
const { loadAppAnalytics } = require('../services/admin-analytics');
const { invalidatePlansCache } = require('../services/billing/catalog');
const { getBillingSummary } = require('../services/billing/entitlements');
const { createPackage, listPackages, removePackage, updatePackage } = require('../services/billing/packages');
const {
  createCoupon,
  createPromoCode,
  deleteCoupon,
  getCoupon,
  listCoupons,
  listPromoCodes,
  updatePromoCode,
} = require('../services/billing/coupons');
const {
  listAllTickets,
  getTicketById,
  addTicketComment,
  addInternalNote,
  adminUpdateTicket,
} = require('../services/support/tickets-store');
const { readAttachment } = require('../services/support/attachments');
const { splitFullName } = require('../utils/user-settings');
const { sendAdminTicketUpdateEmail } = require('../services/support/ticket-email');
const {
  CATEGORY_LABELS,
  STATUS_LABELS,
  URGENCY_LABELS,
  TICKET_STATUSES,
  TICKET_URGENCIES,
} = require('../services/support/schema');

function serializeAdminTicket(ticket, { includeInternalNotes = true } = {}) {
  const payload = {
    id: ticket.id,
    number: ticket.number,
    subject: ticket.subject,
    summary: ticket.summary,
    category: ticket.category,
    categoryLabel: CATEGORY_LABELS[ticket.category] || ticket.category,
    urgency: ticket.urgency,
    urgencyLabel: URGENCY_LABELS[ticket.urgency] || ticket.urgency,
    status: ticket.status,
    statusLabel: STATUS_LABELS[ticket.status] || ticket.status,
    contact_email: ticket.contact_email,
    user_id: ticket.user_id,
    email_sent: ticket.email_sent,
    attachments: ticket.attachments || [],
    attachment_count: Array.isArray(ticket.attachments) ? ticket.attachments.length : 0,
    transcript: ticket.transcript || null,
    diagnostics: ticket.diagnostics || null,
    client_context: ticket.client_context || null,
    comments: ticket.comments || [],
    chat_session_id: ticket.chat_session_id || null,
    created_at: ticket.created_at,
    updated_at: ticket.updated_at,
  };
  if (includeInternalNotes) {
    payload.internal_notes = ticket.internal_notes || [];
  }
  return payload;
}

const router = express.Router();

// Lightweight authorization check used by the admin entry screen. All future
// /api/admin endpoints must use both middleware functions as well.
router.get('/session', requireAuth, requireAdmin, (req, res) => {
  res.json({
    authenticated: true,
    admin: {
      uid: req.user.uid,
      email: req.user.email || null,
      role: req.user.role,
    },
  });
});

router.get('/analytics', requireAuth, requireAdmin, async (req, res) => {
  try {
    res.json(await loadAppAnalytics(auth, db));
  } catch (error) {
    console.error('[admin] Failed to load app analytics:', error);
    res.status(500).json({ error: 'Failed to load app analytics' });
  }
});

function serializeUser(user, settings = null, nameSignal = null) {
  const signalName = typeof nameSignal === 'string' ? nameSignal.trim() : '';
  const fromSignal = signalName ? splitFullName(signalName) : null;
  const firstName = fromSignal?.firstName || settings?.first_name || null;
  const lastName = fromSignal
    ? (fromSignal.lastName || null)
    : (settings?.last_name || null);
  const profileName = [firstName, lastName].filter(Boolean).join(' ').trim();

  return {
    uid: user.uid,
    email: user.email || null,
    emailVerified: user.emailVerified === true,
    displayName: profileName || user.displayName || null,
    phoneNumber: user.phoneNumber || null,
    disabled: user.disabled === true,
    role: user.customClaims?.role === 'ADMIN' ? 'ADMIN' : 'USER',
    providers: (user.providerData || []).map((provider) => provider.providerId),
    createdAt: user.metadata?.creationTime || null,
    lastSignInAt: user.metadata?.lastSignInTime || null,
    lastRefreshAt: user.metadata?.lastRefreshTime || null,
    profile: {
      firstName,
      lastName,
      onboardingCompleted: settings?.onboarding_completed === true,
      smsOptIn: settings?.sms_opt_in === true,
    },
  };
}

router.get('/users', requireAuth, requireAdmin, async (req, res) => {
  try {
    const result = await listAdminUsers(auth, db, serializeUser, req.query);
    res.json({
      users: result.users,
      page: result.page,
      limit: result.limit,
      total: result.total,
      totalPages: result.totalPages,
      hasMore: result.hasMore,
      nextPageToken: null,
    });
  } catch (error) {
    console.error('[admin] Failed to list users:', error);
    res.status(500).json({ error: 'Failed to load users' });
  }
});

router.get('/users/:uid', requireAuth, requireAdmin, async (req, res) => {
  try {
    const uid = String(req.params.uid || '').trim();
    if (!uid) return res.status(400).json({ error: 'Missing user ID' });

    const [user, settingsSnapshot, receiptsSnapshot, groupsCount, signalsCount, aliasesSnapshot, billing, identitySignalsSnapshot] = await Promise.all([
      auth.getUser(uid),
      db.collection('user_settings').doc(uid).get(),
      db.collection('receipts').where('user_id', '==', uid)
        .select('source', 'image_pathname', 'media_type', 'tags').get(),
      db.collection('groups').where('user_id', '==', uid).count().get(),
      db.collection('monitors').where('user_id', '==', uid).count().get(),
      db.collection('phone_aliases').where('user_id', '==', uid).get(),
      getBillingSummary(uid),
      db.collection('identity_signals').where('user_id', '==', uid).get(),
    ]);

    const primaryPhone = user.phoneNumber || null;
    const aliases = [...new Set(aliasesSnapshot.docs
      .map((doc) => doc.data())
      .filter((alias) => alias.verified === true && alias.active !== false)
      .map((alias) => alias.phone_number)
      .filter((phone) => typeof phone === 'string' && phone && phone !== primaryPhone))];
    const nameSignal = identitySignalsSnapshot.docs
      .map((doc) => doc.data())
      .filter((signal) => signal.signal_type === 'name')
      .sort((a, b) => {
        const left = Date.parse(a.updated_at || a.created_at || '') || 0;
        const right = Date.parse(b.updated_at || b.created_at || '') || 0;
        return right - left;
      })[0]?.signal_value || null;

    res.json({
      user: serializeUser(user, settingsSnapshot.exists ? settingsSnapshot.data() : null, nameSignal),
      phoneNumbers: { primary: primaryPhone, aliases },
      counts: {
        receipts: receiptsSnapshot.size,
        groups: groupsCount.data().count,
        signals: signalsCount.data().count,
      },
      receiptSources: countReceiptSources(receiptsSnapshot.docs.map((doc) => doc.data())),
      billing,
    });
  } catch (error) {
    if (error.code === 'auth/user-not-found') {
      return res.status(404).json({ error: 'User not found' });
    }
    console.error('[admin] Failed to load user:', error);
    res.status(500).json({ error: 'Failed to load user details' });
  }
});

router.patch('/users/:uid/status', requireAuth, requireAdmin, async (req, res) => {
  try {
    const uid = String(req.params.uid || '').trim();
    const user = await setUserDisabled(auth, req.user.uid, uid, req.body?.disabled);
    res.json({ user: serializeUser(user) });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    if (error.code === 'auth/user-not-found') {
      return res.status(404).json({ error: 'User not found' });
    }
    console.error('[admin] Failed to update user status:', error);
    res.status(500).json({ error: 'Failed to update user status' });
  }
});

function sendSubscriptionError(res, error, fallback) {
  if (error && error.status) return res.status(error.status).json({ error: error.message });
  console.error(fallback, error);
  return res.status(500).json({ error: fallback });
}

router.post('/users/:uid/subscription', requireAuth, requireAdmin, async (req, res) => {
  try {
    const uid = String(req.params.uid || '').trim();
    await assignUserPlan(uid, {
      planId: req.body?.planId,
      mode: req.body?.mode,
      endsAt: req.body?.endsAt,
      actorUid: req.user.uid,
    });
    res.json({ billing: await getBillingSummary(uid) });
  } catch (error) {
    sendSubscriptionError(res, error, '[admin] Failed to assign subscription:');
  }
});

router.post('/users/:uid/subscription/cancel', requireAuth, requireAdmin, async (req, res) => {
  try {
    const uid = String(req.params.uid || '').trim();
    await cancelUserSubscription(uid, {
      when: req.body?.when,
      actorUid: req.user.uid,
    });
    res.json({ billing: await getBillingSummary(uid) });
  } catch (error) {
    sendSubscriptionError(res, error, '[admin] Failed to cancel subscription:');
  }
});

router.get('/users/:uid/activity', requireAuth, requireAdmin, async (req, res) => {
  try {
    const uid = String(req.params.uid || '').trim();
    if (!uid) return res.status(400).json({ error: 'Missing user ID' });
    res.json(await listUserActivity(db, uid, req.query));
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ error: error.message });
    console.error('[admin] Failed to load user activity:', error);
    res.status(500).json({ error: 'Failed to load user activity' });
  }
});

const USAGE_TOTAL_FIELDS = [
  'request_count', 'success_count', 'failed_count', 'unreported_count',
  'input_tokens', 'output_tokens', 'total_tokens', 'cached_input_tokens',
];

function usageTotals(data = {}) {
  return Object.fromEntries(USAGE_TOTAL_FIELDS.map((field) => [field, data[field] || 0]));
}

router.get('/users/:uid/ai-usage', requireAuth, requireAdmin, async (req, res) => {
  try {
    const uid = String(req.params.uid || '').trim();
    if (!uid) return res.status(400).json({ error: 'Missing user ID' });

    const usageRef = db.collection('ai_usage').doc(uid);
    const eventRef = usageRef.collection('events');
    const pageToken = typeof req.query.pageToken === 'string' ? req.query.pageToken : null;
    const group = typeof req.query.group === 'string' ? req.query.group : 'all';

    const days = Array.from({ length: 30 }, (_, index) => {
      const day = new Date(Date.now() - index * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      return usageRef.collection('daily').doc(day);
    });
    const [summarySnap, dailySnaps, eventsSnap] = await Promise.all([
      usageRef.get(),
      db.getAll(...days),
      eventRef.get(),
    ]);
    const last30Days = usageTotals();
    for (const snapshot of dailySnaps) {
      const totals = usageTotals(snapshot.data());
      for (const field of USAGE_TOTAL_FIELDS) last30Days[field] += totals[field];
    }

    const allEvents = eventsSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
    const page = filterAndPageAiEvents(allEvents, group, pageToken);
    if (!page) return res.status(400).json({ error: 'Invalid activity filter or page' });
    const summary = summarySnap.data() || {};
    const costEstimate = summarizeOpenAiCost(allEvents);
    res.json({
      allTime: usageTotals(summary),
      last30Days,
      byFeature: Object.fromEntries(
        Object.entries(summary.features || {}).map(([feature, totals]) => [feature, usageTotals(totals)])
      ),
      costEstimate,
      group,
      events: page.documents.map((event) => ({
        ...event,
        estimatedCostUsd: estimateOpenAiCost(event),
      })),
      nextPageToken: page.nextPageToken,
    });
  } catch (error) {
    console.error('[admin] Failed to load AI usage:', error);
    res.status(500).json({ error: 'Failed to load AI usage' });
  }
});

function sendPackageError(res, error, fallback) {
  if (error && error.status) return res.status(error.status).json({ error: error.message });
  console.error(fallback, error);
  return res.status(500).json({ error: fallback });
}

router.get('/packages', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const packages = await listPackages();
    invalidatePlansCache();
    res.json({ packages });
  } catch (error) {
    sendPackageError(res, error, 'Failed to load packages');
  }
});

router.post('/packages', requireAuth, requireAdmin, async (req, res) => {
  try {
    const pkg = await createPackage(req.body);
    invalidatePlansCache();
    res.status(201).json({ package: pkg });
  } catch (error) {
    sendPackageError(res, error, 'Failed to add package');
  }
});

router.patch('/packages/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const pkg = await updatePackage(req.params.id, req.body);
    invalidatePlansCache();
    res.json({ package: pkg });
  } catch (error) {
    sendPackageError(res, error, 'Failed to update package');
  }
});

router.delete('/packages/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const result = await removePackage(req.params.id);
    invalidatePlansCache();
    res.json(result);
  } catch (error) {
    sendPackageError(res, error, 'Failed to remove package');
  }
});

function sendCouponError(res, error, fallback) {
  if (error && error.status) return res.status(error.status).json({ error: error.message });
  console.error(fallback, error);
  return res.status(500).json({ error: fallback });
}

router.get('/coupons', requireAuth, requireAdmin, async (_req, res) => {
  try {
    const coupons = await listCoupons();
    res.json({ coupons });
  } catch (error) {
    sendCouponError(res, error, 'Failed to load coupons');
  }
});

router.post('/coupons', requireAuth, requireAdmin, async (req, res) => {
  try {
    const coupon = await createCoupon(req.body);
    res.status(201).json({ coupon });
  } catch (error) {
    sendCouponError(res, error, 'Failed to create coupon');
  }
});

router.get('/coupons/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const coupon = await getCoupon(req.params.id);
    res.json({ coupon });
  } catch (error) {
    sendCouponError(res, error, 'Failed to load coupon');
  }
});

router.delete('/coupons/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const result = await deleteCoupon(req.params.id);
    res.json(result);
  } catch (error) {
    sendCouponError(res, error, 'Failed to delete coupon');
  }
});

router.get('/coupons/:id/promo-codes', requireAuth, requireAdmin, async (req, res) => {
  try {
    const activeRaw = typeof req.query.active === 'string' ? req.query.active.trim() : '';
    const active = activeRaw === 'true' ? true : activeRaw === 'false' ? false : undefined;
    const promoCodes = await listPromoCodes({ couponId: req.params.id, active });
    res.json({ promoCodes });
  } catch (error) {
    sendCouponError(res, error, 'Failed to load promo codes');
  }
});

router.post('/coupons/:id/promo-codes', requireAuth, requireAdmin, async (req, res) => {
  try {
    const promoCode = await createPromoCode(req.params.id, req.body);
    res.status(201).json({ promoCode });
  } catch (error) {
    sendCouponError(res, error, 'Failed to create promo code');
  }
});

router.patch('/promo-codes/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const promoCode = await updatePromoCode(req.params.id, req.body);
    res.json({ promoCode });
  } catch (error) {
    sendCouponError(res, error, 'Failed to update promo code');
  }
});

router.get('/tickets', requireAuth, requireAdmin, async (req, res) => {
  try {
    const statusRaw = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';
    const status =
      statusRaw === 'all' || TICKET_STATUSES.includes(statusRaw) ? statusRaw : 'all';
    const from = typeof req.query.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from)
      ? req.query.from
      : null;
    const to = typeof req.query.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to)
      ? req.query.to
      : null;
    const requestedLimit = Number.parseInt(req.query.limit, 10);
    const limit = Number.isFinite(requestedLimit)
      ? Math.min(500, Math.max(1, requestedLimit))
      : 200;

    if (from && to && from > to) {
      return res.status(400).json({ error: 'From date must be on or before to date.' });
    }

    const tickets = await listAllTickets({ status, from, to, limit });
    res.json({
      tickets: tickets.map((ticket) =>
        serializeAdminTicket(ticket, { includeInternalNotes: false }),
      ),
      filters: { status, from, to, limit },
    });
  } catch (error) {
    console.error('[admin] Failed to list tickets:', error);
    res.status(500).json({ error: 'Failed to load support tickets' });
  }
});

/** Serve a support-ticket screenshot for admins (pathnames live under support/{uid}/…). */
router.get('/support-attachments', requireAuth, requireAdmin, async (req, res) => {
  try {
    const pathname = typeof req.query.pathname === 'string' ? req.query.pathname : '';
    if (
      !pathname ||
      !pathname.startsWith('support/') ||
      pathname.includes('..') ||
      pathname.includes('\\')
    ) {
      return res.status(404).json({ error: 'Not found' });
    }

    const content = await readAttachment(pathname);
    if (!content) return res.status(404).json({ error: 'Not found' });

    const lower = pathname.toLowerCase();
    let contentType = 'application/octet-stream';
    if (lower.endsWith('.png')) contentType = 'image/png';
    else if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) contentType = 'image/jpeg';
    else if (lower.endsWith('.webp')) contentType = 'image/webp';
    else if (lower.endsWith('.gif')) contentType = 'image/gif';

    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'private, no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(content);
  } catch (error) {
    console.error('[admin] Failed to serve support attachment:', error);
    return res.status(500).json({ error: 'Failed to load screenshot' });
  }
});

router.get('/tickets/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const ticket = await getTicketById(req.params.id);
    if (!ticket) return res.status(404).json({ error: 'Ticket not found' });
    res.json({ ticket: serializeAdminTicket(ticket) });
  } catch (error) {
    console.error('[admin] Failed to load ticket:', error);
    res.status(500).json({ error: 'Failed to load ticket' });
  }
});

router.patch('/tickets/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const body = req.body || {};
    const patch = {};
    if (body.status !== undefined) {
      if (!TICKET_STATUSES.includes(body.status)) {
        return res.status(400).json({ error: 'Invalid status' });
      }
      patch.status = body.status;
    }
    if (body.urgency !== undefined) {
      if (!TICKET_URGENCIES.includes(body.urgency)) {
        return res.status(400).json({ error: 'Invalid urgency' });
      }
      patch.urgency = body.urgency;
    }
    if (Object.keys(patch).length === 0) {
      return res.status(400).json({ error: 'Provide status and/or urgency to update.' });
    }

    const before = await getTicketById(req.params.id);
    if (!before) return res.status(404).json({ error: 'Ticket not found' });

    const ticket = await adminUpdateTicket(req.params.id, patch);
    if (!ticket) return res.status(404).json({ error: 'Ticket not found' });

    const changes = [];
    if (patch.status !== undefined && before.status !== ticket.status) {
      changes.push({
        label: 'Status',
        from: STATUS_LABELS[before.status] || before.status,
        to: STATUS_LABELS[ticket.status] || ticket.status,
      });
    }
    if (patch.urgency !== undefined && before.urgency !== ticket.urgency) {
      changes.push({
        label: 'Urgency',
        from: URGENCY_LABELS[before.urgency] || before.urgency,
        to: URGENCY_LABELS[ticket.urgency] || ticket.urgency,
      });
    }
    if (changes.length > 0) {
      await sendAdminTicketUpdateEmail({
        kind: 'fields',
        ticketId: ticket.id,
        number: ticket.number,
        subject: ticket.subject,
        userEmail: ticket.contact_email,
        changes,
      });
    }

    res.json({ ticket: serializeAdminTicket(ticket) });
  } catch (error) {
    if (error.status === 400) {
      return res.status(400).json({ error: error.message });
    }
    console.error('[admin] Failed to update ticket:', error);
    res.status(500).json({ error: 'Failed to update ticket' });
  }
});

router.post('/tickets/:id/comments', requireAuth, requireAdmin, async (req, res) => {
  try {
    const text = typeof req.body?.text === 'string' ? req.body.text : '';
    const ticket = await addTicketComment(req.params.id, {
      text,
      author_uid: req.user.uid,
      author_email: req.user.email || null,
      author_role: 'admin',
    });
    if (!ticket) return res.status(404).json({ error: 'Ticket not found' });

    await sendAdminTicketUpdateEmail({
      kind: 'comment',
      ticketId: ticket.id,
      number: ticket.number,
      subject: ticket.subject,
      userEmail: ticket.contact_email,
      commentText: text.trim(),
    });

    res.status(201).json({ ticket: serializeAdminTicket(ticket) });
  } catch (error) {
    if (error.status === 400) {
      return res.status(400).json({ error: error.message });
    }
    console.error('[admin] Failed to add ticket comment:', error);
    res.status(500).json({ error: 'Failed to add comment' });
  }
});

router.post('/tickets/:id/internal-notes', requireAuth, requireAdmin, async (req, res) => {
  try {
    const text = typeof req.body?.text === 'string' ? req.body.text : '';
    const ticket = await addInternalNote(req.params.id, {
      text,
      author_uid: req.user.uid,
      author_email: req.user.email || null,
    });
    if (!ticket) return res.status(404).json({ error: 'Ticket not found' });
    res.status(201).json({ ticket: serializeAdminTicket(ticket) });
  } catch (error) {
    if (error.status === 400) {
      return res.status(400).json({ error: error.message });
    }
    console.error('[admin] Failed to add internal note:', error);
    res.status(500).json({ error: 'Failed to add internal note' });
  }
});

module.exports = router;
