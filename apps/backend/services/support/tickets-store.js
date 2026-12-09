/**
 * Firestore access for support_tickets.
 */

const { admin, db } = require('../../config/firebase');
const {
  DEFAULT_TICKET_STATUS,
  EDITABLE_TICKET_STATUS,
  TICKET_STATUSES,
  TICKET_URGENCIES,
  normalizeTicketStatus,
} = require('./schema');
const { normalizeMessageId } = require('./support-addresses');

const SUPPORT_TICKETS = 'support_tickets';
const COUNTERS = 'counters';
const TICKET_COUNTER_DOC = 'support_tickets';

function toIso(value) {
  if (!value) return value ?? null;
  if (typeof value === 'string') return value;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function normalizeAttachments(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (entry) =>
      entry &&
      typeof entry.pathname === 'string' &&
      entry.pathname.length > 0 &&
      typeof entry.filename === 'string',
  );
}

function normalizeComments(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry) => ({
      id: entry?.id || null,
      text: String(entry?.text || ''),
      author_uid: entry?.author_uid || null,
      author_email: entry?.author_email || null,
      author_role: entry?.author_role === 'admin' ? 'admin' : 'user',
      attachments: normalizeAttachments(entry?.attachments),
      created_at: toIso(entry?.created_at) ?? entry?.created_at ?? null,
    }))
    .filter((entry) => entry.text.trim().length > 0 || entry.attachments.length > 0);
}

/** Admin-only notes. User and assistant serializers must not copy this field. */
function normalizeInternalNotes(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry) => ({
      id: entry?.id || null,
      text: String(entry?.text || '').trim(),
      author_uid: entry?.author_uid || null,
      author_email: entry?.author_email || null,
      created_at: toIso(entry?.created_at) ?? entry?.created_at ?? null,
    }))
    .filter((entry) => entry.text.length > 0);
}

function docToTicket(doc) {
  const data = doc.data() || {};
  return {
    id: doc.id,
    user_id: data.user_id,
    number: data.number,
    subject: data.subject,
    summary: data.summary,
    category: data.category,
    urgency: data.urgency,
    status: normalizeTicketStatus(data.status),
    contact_email: data.contact_email,
    attachments: Array.isArray(data.attachments) ? data.attachments : [],
    chat_session_id: data.chat_session_id ?? null,
    transcript: data.transcript ?? null,
    diagnostics: data.diagnostics ?? null,
    client_context: data.client_context ?? null,
    comments: normalizeComments(data.comments),
    internal_notes: normalizeInternalNotes(data.internal_notes),
    outbound_message_ids: Array.isArray(data.outbound_message_ids)
      ? data.outbound_message_ids.map((id) => normalizeMessageId(id)).filter(Boolean)
      : [],
    email_sent: Boolean(data.email_sent),
    created_at: toIso(data.created_at) ?? data.created_at,
    updated_at: toIso(data.updated_at) ?? data.updated_at,
  };
}

async function nextTicketNumber() {
  const ref = db.collection(COUNTERS).doc(TICKET_COUNTER_DOC);
  const number = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const current = snap.exists ? Number(snap.data()?.value || 0) : 0;
    const next = current + 1;
    tx.set(ref, { value: next, updated_at: new Date().toISOString() }, { merge: true });
    return next;
  });
  return number;
}

async function createTicket(userId, input) {
  const now = new Date().toISOString();
  const number = await nextTicketNumber();
  const ref = db.collection(SUPPORT_TICKETS).doc();
  const data = {
    user_id: userId,
    number,
    subject: input.subject,
    summary: input.summary,
    category: input.category,
    urgency: input.urgency,
    contact_email: input.contact_email,
    attachments: input.attachments || [],
    chat_session_id: input.chat_session_id ?? null,
    transcript: input.transcript ?? null,
    diagnostics: input.diagnostics ?? null,
    client_context: input.client_context ?? null,
    status: DEFAULT_TICKET_STATUS,
    email_sent: false,
    created_at: now,
    updated_at: now,
  };
  await ref.set(data);
  return { id: ref.id, ...data };
}

async function listUserTickets(userId, limit = 10) {
  const capped = Math.min(Math.max(Number(limit) || 10, 1), 100);
  let snapshot;
  try {
    snapshot = await db
      .collection(SUPPORT_TICKETS)
      .where('user_id', '==', userId)
      .orderBy('created_at', 'desc')
      .limit(capped)
      .get();
  } catch (error) {
    console.warn('[support] listUserTickets ordered query failed, falling back:', error.message);
    snapshot = await db.collection(SUPPORT_TICKETS).where('user_id', '==', userId).get();
  }

  const rows = [];
  snapshot.forEach((doc) => rows.push(docToTicket(doc)));
  rows.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  return rows.slice(0, capped);
}

async function findUserTicket(userId, { ticketId, ticketNumber } = {}) {
  if (ticketId) {
    const doc = await db.collection(SUPPORT_TICKETS).doc(ticketId).get();
    if (!doc.exists) return null;
    const ticket = docToTicket(doc);
    return ticket.user_id === userId ? ticket : null;
  }

  if (ticketNumber != null) {
    const snap = await db
      .collection(SUPPORT_TICKETS)
      .where('user_id', '==', userId)
      .where('number', '==', Number(ticketNumber))
      .limit(1)
      .get();
    if (snap.empty) return null;
    return docToTicket(snap.docs[0]);
  }

  return null;
}

async function findDuplicateTicket(userId, chatSessionId, subject) {
  if (!chatSessionId || !subject) return null;
  const snap = await db
    .collection(SUPPORT_TICKETS)
    .where('user_id', '==', userId)
    .where('chat_session_id', '==', chatSessionId)
    .where('subject', '==', subject)
    .limit(1)
    .get()
    .catch(async () => {
      // Fallback without composite index
      const all = await db
        .collection(SUPPORT_TICKETS)
        .where('user_id', '==', userId)
        .where('chat_session_id', '==', chatSessionId)
        .get();
      const match = all.docs.find((doc) => doc.data()?.subject === subject);
      return match ? { empty: false, docs: [match] } : { empty: true, docs: [] };
    });

  if (snap.empty) return null;
  return docToTicket(snap.docs[0]);
}

async function countTicketsSince(userId, sinceIso) {
  const snap = await db
    .collection(SUPPORT_TICKETS)
    .where('user_id', '==', userId)
    .where('created_at', '>=', sinceIso)
    .get()
    .catch(async () => {
      const all = await db.collection(SUPPORT_TICKETS).where('user_id', '==', userId).get();
      const filtered = all.docs.filter((doc) => String(doc.data()?.created_at || '') >= sinceIso);
      return { size: filtered.length, docs: filtered };
    });
  return snap.size;
}

async function updateTicket(userId, ticketId, patch) {
  const ref = db.collection(SUPPORT_TICKETS).doc(ticketId);
  const doc = await ref.get();
  if (!doc.exists) return null;
  const current = docToTicket(doc);
  if (current.user_id !== userId) return null;
  if (current.status !== EDITABLE_TICKET_STATUS) {
    const err = new Error('Ticket is not editable');
    err.code = 'not_editable';
    err.ticket = current;
    throw err;
  }

  const next = {
    subject: patch.subject,
    summary: patch.summary,
    category: patch.category,
    urgency: patch.urgency,
    updated_at: new Date().toISOString(),
  };
  if (patch.attachments !== undefined) next.attachments = patch.attachments;

  await ref.update(next);
  return findUserTicket(userId, { ticketId });
}

async function closeTicket(userId, ticketId) {
  const ref = db.collection(SUPPORT_TICKETS).doc(ticketId);
  const doc = await ref.get();
  if (!doc.exists) return null;
  const current = docToTicket(doc);
  if (current.user_id !== userId) return null;
  if (current.status === 'closed') return current;

  await ref.update({
    status: 'closed',
    updated_at: new Date().toISOString(),
  });
  return findUserTicket(userId, { ticketId });
}

async function setTicketAttachments(userId, ticketId, attachments) {
  const ref = db.collection(SUPPORT_TICKETS).doc(ticketId);
  const doc = await ref.get();
  if (!doc.exists) return null;
  const current = docToTicket(doc);
  if (current.user_id !== userId) return null;
  if (current.status !== EDITABLE_TICKET_STATUS) return null;

  await ref.update({
    attachments,
    updated_at: new Date().toISOString(),
  });
  return findUserTicket(userId, { ticketId });
}

async function markEmailSent(ticketId) {
  await db.collection(SUPPORT_TICKETS).doc(ticketId).update({
    email_sent: true,
    updated_at: new Date().toISOString(),
  });
}

async function ticketHasAttachment(userId, pathname) {
  const snap = await db.collection(SUPPORT_TICKETS).where('user_id', '==', userId).get();
  return snap.docs.some((doc) => {
    const attachments = doc.data()?.attachments;
    return Array.isArray(attachments) && attachments.some((a) => a?.pathname === pathname);
  });
}

function startOfDayIso(dateStr) {
  return `${String(dateStr).slice(0, 10)}T00:00:00.000Z`;
}

function endOfDayIso(dateStr) {
  return `${String(dateStr).slice(0, 10)}T23:59:59.999Z`;
}

/**
 * Admin listing across all users. Supports optional status + created_at date range.
 * Falls back to in-memory filter if a composite index is missing.
 */
async function getTicketById(ticketId) {
  if (!ticketId) return null;
  const doc = await db.collection(SUPPORT_TICKETS).doc(ticketId).get();
  if (!doc.exists) return null;
  return docToTicket(doc);
}

async function findTicketByNumber(ticketNumber) {
  const number = Number(ticketNumber);
  if (!Number.isFinite(number) || number <= 0) return null;
  const snap = await db
    .collection(SUPPORT_TICKETS)
    .where('number', '==', number)
    .limit(1)
    .get();
  if (snap.empty) return null;
  return docToTicket(snap.docs[0]);
}

async function recordOutboundMessageId(ticketId, messageId) {
  const normalized = normalizeMessageId(messageId);
  if (!ticketId || !normalized) return;
  await db
    .collection(SUPPORT_TICKETS)
    .doc(ticketId)
    .update({
      outbound_message_ids: admin.firestore.FieldValue.arrayUnion(normalized),
      updated_at: new Date().toISOString(),
    });
}

async function findTicketByOutboundMessageId(messageId) {
  const normalized = normalizeMessageId(messageId);
  if (!normalized) return null;
  const snap = await db
    .collection(SUPPORT_TICKETS)
    .where('outbound_message_ids', 'array-contains', normalized)
    .limit(1)
    .get();
  if (snap.empty) return null;
  return docToTicket(snap.docs[0]);
}

/** Admin-only field updates (status / urgency). */
async function adminUpdateTicket(ticketId, patch = {}) {
  const ref = db.collection(SUPPORT_TICKETS).doc(ticketId);
  const doc = await ref.get();
  if (!doc.exists) return null;

  const updates = { updated_at: new Date().toISOString() };
  let changed = false;

  if (patch.status !== undefined) {
    if (!TICKET_STATUSES.includes(patch.status)) {
      const err = new Error('Invalid status');
      err.status = 400;
      throw err;
    }
    updates.status = patch.status;
    changed = true;
  }

  if (patch.urgency !== undefined) {
    if (!TICKET_URGENCIES.includes(patch.urgency)) {
      const err = new Error('Invalid urgency');
      err.status = 400;
      throw err;
    }
    updates.urgency = patch.urgency;
    changed = true;
  }

  if (!changed) {
    const err = new Error('No valid fields to update');
    err.status = 400;
    throw err;
  }

  await ref.update(updates);
  return getTicketById(ticketId);
}

async function addTicketComment(ticketId, comment) {
  const text = String(comment?.text || '').trim();
  const attachments = normalizeAttachments(comment?.attachments);
  if (!text && attachments.length === 0) {
    const err = new Error('Comment text is required');
    err.status = 400;
    throw err;
  }
  if (text.length > 4000) {
    const err = new Error('Comment must be 4000 characters or fewer');
    err.status = 400;
    throw err;
  }

  const ref = db.collection(SUPPORT_TICKETS).doc(ticketId);
  const doc = await ref.get();
  if (!doc.exists) return null;

  const current = docToTicket(doc);
  if (comment.requireOpen && current.status === 'closed') {
    const err = new Error('This ticket is closed, so it can\'t receive updates.');
    err.status = 409;
    throw err;
  }

  const now = new Date().toISOString();
  const entry = {
    id: `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    text,
    author_uid: comment.author_uid || null,
    author_email: comment.author_email || null,
    author_role: comment.author_role === 'admin' ? 'admin' : 'user',
    attachments,
    created_at: now,
  };

  const existing = normalizeComments(doc.data()?.comments);
  const comments = [...existing, entry];
  const updates = {
    comments,
    updated_at: now,
  };

  // Customer follow-ups on in-progress tickets go back to "new" so support sees them.
  if (comment.reopenIfAnswered && current.status === 'in_progress') {
    updates.status = DEFAULT_TICKET_STATUS;
  }

  await ref.update(updates);

  return getTicketById(ticketId);
}

/**
 * Append an admin-only note. Does not email the customer or change ticket status.
 */
async function addInternalNote(ticketId, note) {
  const text = String(note?.text || '').trim();
  if (!text) {
    const err = new Error('Note text is required');
    err.status = 400;
    throw err;
  }
  if (text.length > 4000) {
    const err = new Error('Note must be 4000 characters or fewer');
    err.status = 400;
    throw err;
  }

  const ref = db.collection(SUPPORT_TICKETS).doc(ticketId);
  const doc = await ref.get();
  if (!doc.exists) return null;

  const now = new Date().toISOString();
  const entry = {
    id: `n_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    text,
    author_uid: note.author_uid || null,
    author_email: note.author_email || null,
    created_at: now,
  };

  await ref.update({
    internal_notes: admin.firestore.FieldValue.arrayUnion(entry),
    updated_at: now,
  });

  return getTicketById(ticketId);
}

async function listAllTickets(opts = {}) {
  const status = opts.status && opts.status !== 'all' ? String(opts.status) : null;
  const from = opts.from ? startOfDayIso(opts.from) : null;
  const to = opts.to ? endOfDayIso(opts.to) : null;
  const limit = Math.min(Math.max(Number(opts.limit) || 200, 1), 500);

  const matchesFilters = (ticket) => {
    if (status && ticket.status !== status) return false;
    const created = String(ticket.created_at || '');
    if (from && created < from) return false;
    if (to && created > to) return false;
    return true;
  };

  try {
    let query = db.collection(SUPPORT_TICKETS);
    if (status === 'in_progress') {
      // Include legacy "answered" docs until they are rewritten.
      query = query.where('status', 'in', ['in_progress', 'answered']);
    } else if (status) {
      query = query.where('status', '==', status);
    }
    if (from) query = query.where('created_at', '>=', from);
    if (to) query = query.where('created_at', '<=', to);
    query = query.orderBy('created_at', 'desc').limit(limit);
    const snap = await query.get();
    return snap.docs.map(docToTicket);
  } catch (error) {
    console.warn('[support] listAllTickets indexed query failed, falling back:', error.message);
    const snap = await db.collection(SUPPORT_TICKETS).get();
    const rows = snap.docs.map(docToTicket).filter(matchesFilters);
    rows.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    return rows.slice(0, limit);
  }
}

module.exports = {
  SUPPORT_TICKETS,
  createTicket,
  listUserTickets,
  findUserTicket,
  findDuplicateTicket,
  countTicketsSince,
  updateTicket,
  closeTicket,
  setTicketAttachments,
  markEmailSent,
  ticketHasAttachment,
  listAllTickets,
  getTicketById,
  findTicketByNumber,
  recordOutboundMessageId,
  findTicketByOutboundMessageId,
  addTicketComment,
  addInternalNote,
  adminUpdateTicket,
  EDITABLE_TICKET_STATUS,
};
