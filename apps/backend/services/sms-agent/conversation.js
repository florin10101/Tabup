/**
 * SMS Conversation Manager
 * Stateful multi-turn tracking across SMS messages (Firestore port of v0).
 */

const { db } = require('../../config/firebase');

const COLLECTION = 'sms_conversations';
/** TTL for conversations - 30 minutes of inactivity */
const CONVERSATION_TTL_MS = 30 * 60 * 1000;
const MAX_MESSAGES = 10;

/**
 * @typedef {{ role: 'user' | 'assistant', content: string, timestamp: string, mediaUrls?: string[] }} ConversationMessage
 * @typedef {{ pendingReceiptId?: string, pendingAction?: string, lastIntent?: string, awaitingConfirmation?: boolean }} ConversationContext
 * @typedef {{ id: string, userId: string, phoneNumber: string, messages: ConversationMessage[], context: ConversationContext, createdAt: string, updatedAt: string }} Conversation
 */

function docToConversation(doc) {
  const data = doc.data() || {};
  return {
    id: doc.id,
    userId: data.user_id,
    phoneNumber: data.phone_number,
    messages: Array.isArray(data.messages) ? data.messages : [],
    context: data.context && typeof data.context === 'object' ? data.context : {},
    createdAt: data.created_at || null,
    updatedAt: data.updated_at || null,
  };
}

/**
 * Get or create a conversation for a user/phone combo.
 * @returns {Promise<Conversation>}
 */
async function getOrCreateConversation(userId, phoneNumber) {
  const snapshot = await db
    .collection(COLLECTION)
    .where('user_id', '==', userId)
    .where('phone_number', '==', phoneNumber)
    .orderBy('updated_at', 'desc')
    .limit(1)
    .get()
    .catch(async (err) => {
      // Fallback when composite index is missing
      console.warn('[sms-agent/conversation] ordered query failed, falling back:', err.message);
      return db
        .collection(COLLECTION)
        .where('user_id', '==', userId)
        .where('phone_number', '==', phoneNumber)
        .limit(5)
        .get();
    });

  if (!snapshot.empty) {
    const docs = snapshot.docs
      .map((doc) => ({ doc, conv: docToConversation(doc) }))
      .sort((a, b) => String(b.conv.updatedAt || '').localeCompare(String(a.conv.updatedAt || '')));
    const { doc, conv } = docs[0];
    const updatedAt = conv.updatedAt ? new Date(conv.updatedAt).getTime() : 0;
    if (Date.now() - updatedAt < CONVERSATION_TTL_MS) {
      return conv;
    }
    await clearConversation(doc.id);
  }

  const now = new Date().toISOString();
  const ref = db.collection(COLLECTION).doc();
  const data = {
    user_id: userId,
    phone_number: phoneNumber,
    messages: [],
    context: {},
    created_at: now,
    updated_at: now,
  };
  await ref.set(data);
  return {
    id: ref.id,
    userId,
    phoneNumber,
    messages: [],
    context: {},
    createdAt: now,
    updatedAt: now,
  };
}

/** @param {string} conversationId @param {ConversationMessage} message */
async function addMessage(conversationId, message) {
  const ref = db.collection(COLLECTION).doc(conversationId);
  const snap = await ref.get();
  if (!snap.exists) throw new Error('Failed to fetch conversation');

  const messages = Array.isArray(snap.data()?.messages) ? snap.data().messages : [];
  const updatedMessages = [...messages, message].slice(-MAX_MESSAGES);

  await ref.update({
    messages: updatedMessages,
    updated_at: new Date().toISOString(),
  });
}

/** @param {string} conversationId @param {Partial<ConversationContext>} context */
async function updateContext(conversationId, context) {
  const ref = db.collection(COLLECTION).doc(conversationId);
  const snap = await ref.get();
  if (!snap.exists) throw new Error('Failed to fetch conversation context');

  const current = snap.data()?.context && typeof snap.data().context === 'object'
    ? snap.data().context
    : {};

  await ref.update({
    context: { ...current, ...context },
    updated_at: new Date().toISOString(),
  });
}

async function clearConversation(conversationId) {
  await db.collection(COLLECTION).doc(conversationId).update({
    messages: [],
    context: {},
    updated_at: new Date().toISOString(),
  });
}

/**
 * @param {ConversationMessage[]} messages
 * @returns {Array<{ role: 'user' | 'assistant', content: string }>}
 */
function formatMessagesForAI(messages) {
  return (messages || []).map((m) => ({
    role: m.role,
    content: m.content,
  }));
}

module.exports = {
  COLLECTION,
  CONVERSATION_TTL_MS,
  getOrCreateConversation,
  addMessage,
  updateContext,
  clearConversation,
  formatMessagesForAI,
};
