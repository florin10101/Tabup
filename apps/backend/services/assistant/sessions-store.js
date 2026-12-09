/**
 * Chat sessions Firestore Data Access
 *
 * A "chat session" is a saved assistant conversation. Two kinds exist:
 * - "chat": a normal conversation the user started from the composer.
 * - "alert": auto-created by the monitor sweep when a signal fires.
 *
 * Firebase Admin bypasses RLS - every function takes `userId` as the first
 * arg and always filters by user_id.
 */

const { db } = require('../../config/firebase');

const CHAT_SESSIONS = 'chat_sessions';
const SESSION_LIST_FIELDS = [
  'user_id',
  'kind',
  'title',
  'monitor_id',
  'unread',
  'created_at',
  'last_message_at',
];

function toIso(value) {
  if (!value) return value ?? null;
  if (typeof value === 'string') return value;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function docToRow(doc, opts = {}) {
  const data = doc.data() || {};
  return {
    id: doc.id,
    user_id: data.user_id,
    kind: data.kind || 'chat',
    title: data.title || 'New chat',
    monitor_id: data.monitor_id ?? null,
    messages: opts.includeMessages === false
      ? []
      : (Array.isArray(data.messages) ? data.messages : []),
    unread: Boolean(data.unread),
    created_at: toIso(data.created_at) ?? data.created_at,
    last_message_at: toIso(data.last_message_at) ?? data.last_message_at,
  };
}

async function listChatSessions(userId, opts = {}) {
  const limit = opts.limit ?? 100;
  const listed = db.collection(CHAT_SESSIONS).where('user_id', '==', userId).select(...SESSION_LIST_FIELDS);
  const snapshot = await listed
    .orderBy('last_message_at', 'desc')
    .limit(limit)
    .get()
    .catch(async (err) => {
      console.warn('[assistant/sessions] listChatSessions ordered query failed, falling back:', err.message);
      return db.collection(CHAT_SESSIONS).where('user_id', '==', userId).select(...SESSION_LIST_FIELDS).get();
    });

  const rows = [];
  snapshot.forEach((doc) => rows.push(docToRow(doc, { includeMessages: false })));
  rows.sort((a, b) => String(b.last_message_at || '').localeCompare(String(a.last_message_at || '')));
  return rows.slice(0, limit);
}

async function getChatSession(userId, sessionId) {
  const doc = await db.collection(CHAT_SESSIONS).doc(sessionId).get();
  if (!doc.exists) return null;
  const row = docToRow(doc);
  if (row.user_id !== userId) return null;
  return row;
}

async function createChatSession(userId, input) {
  const now = new Date().toISOString();
  const ref = db.collection(CHAT_SESSIONS).doc();
  const data = {
    user_id: userId,
    kind: input.kind || 'chat',
    title: input.title,
    monitor_id: input.monitorId ?? null,
    messages: input.messages || [],
    unread: input.unread ?? false,
    created_at: now,
    last_message_at: now,
  };
  await ref.set(data);
  return { id: ref.id, ...data };
}

async function updateChatSession(userId, sessionId, updates) {
  const ref = db.collection(CHAT_SESSIONS).doc(sessionId);
  const doc = await ref.get();
  if (!doc.exists) return null;
  if (doc.data()?.user_id !== userId) return null;

  const patch = {
    last_message_at: new Date().toISOString(),
  };
  if (typeof updates.title === 'string') patch.title = updates.title;
  if (Array.isArray(updates.messages)) patch.messages = updates.messages;
  if (typeof updates.unread === 'boolean') patch.unread = updates.unread;

  await ref.update(patch);
  return getChatSession(userId, sessionId);
}

async function deleteChatSession(userId, sessionId) {
  const ref = db.collection(CHAT_SESSIONS).doc(sessionId);
  const doc = await ref.get();
  if (!doc.exists) return false;
  if (doc.data()?.user_id !== userId) return false;
  await ref.delete();
  return true;
}

async function getUnreadChatSessionCount(userId) {
  const snapshot = await db
    .collection(CHAT_SESSIONS)
    .where('user_id', '==', userId)
    .where('unread', '==', true)
    .get()
    .catch(async (err) => {
      console.warn('[assistant/sessions] getUnreadChatSessionCount failed, falling back:', err.message);
      const all = await db.collection(CHAT_SESSIONS).where('user_id', '==', userId).get();
      let count = 0;
      all.forEach((doc) => {
        if (doc.data()?.unread === true) count += 1;
      });
      return { size: count };
    });
  return snapshot.size;
}

module.exports = {
  listChatSessions,
  getChatSession,
  createChatSession,
  updateChatSession,
  deleteChatSession,
  getUnreadChatSessionCount,
};
