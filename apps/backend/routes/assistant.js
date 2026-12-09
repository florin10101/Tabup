const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { runAssistantChat } = require('../services/assistant/chat');
const { ACTIVITY_ACTIONS, ACTIVITY_OUTCOMES, recordActivitySafely } = require('../services/activity-log');
const { activitySourceFromRequest } = require('../utils/activity-source');
const { db } = require('../config/firebase');
const {
  listChatSessions,
  getChatSession,
  createChatSession,
  updateChatSession,
  deleteChatSession,
} = require('../services/assistant/sessions-store');
const { sweepAllMonitorsForRead } = require('../services/monitors/sweep');
const {
  checkAssistantTokenCapacity,
  recordAssistantTokenUsage,
} = require('../services/billing/entitlements');

const router = express.Router();

/**
 * POST /api/assistant/chat
 * Body: {
 *   messages: [{ role, content, toolInvocations?, attachments? }],
 *   pageContext?: { type, id? }
 * }
 */
router.post('/chat', requireAuth, async (req, res) => {
  const pageContext = req.body?.pageContext;
  const isSupportChat = req.body?.support === true || pageContext?.type === 'support' || pageContext?.type === 'ticket';
  if (!isSupportChat) {
    const capacity = await checkAssistantTokenCapacity(req.user.uid);
    if (!capacity.allowed) return res.status(402).json(capacity.payload);
  }

  try {
    const { messages } = req.body || {};
    const result = await runAssistantChat({
      userId: req.user.uid,
      messages,
      pageContext,
      support: isSupportChat,
      activitySource: activitySourceFromRequest(req),
    });
    if (!isSupportChat) {
      await recordAssistantTokenUsage(req.user.uid, result.usage);
    }
    await recordActivitySafely(req.user.uid, {
      action: ACTIVITY_ACTIONS.ASSISTANT_CHAT,
      outcome: ACTIVITY_OUTCOMES.SUCCESS,
      source: activitySourceFromRequest(req),
    });
    res.json({ success: true, ...result });
  } catch (error) {
    console.error('[assistant/chat]', error);
    const status = error.statusCode || 500;
    await recordActivitySafely(req.user.uid, {
      action: ACTIVITY_ACTIONS.ASSISTANT_CHAT,
      outcome: ACTIVITY_OUTCOMES.FAILED,
      source: activitySourceFromRequest(req),
      errorCode: 'ASSISTANT_CHAT_FAILED',
      httpStatus: status,
    });
    res.status(status).json({
      error: error.message || 'Assistant chat failed',
    });
  }
});

/**
 * POST /api/assistant/confirm-delete
 * Explicit delete after proposeDeleteReceipt (UI or API client confirms).
 * Body: { receiptId: string }
 */
router.post('/confirm-delete', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const receiptId = req.body?.receiptId;
    if (!receiptId) {
      return res.status(400).json({ error: 'Missing receiptId' });
    }

    const docRef = db.collection('receipts').doc(receiptId);
    const doc = await docRef.get();
    const data = doc.exists ? doc.data() : null;
    if (!doc.exists || data?.user_id !== uid) {
      return res.status(404).json({ error: 'Receipt not found' });
    }

    const { isReceiptDeleted, softDeleteReceiptDoc } = require('../utils/receipt-trash');
    if (!isReceiptDeleted(data)) {
      await softDeleteReceiptDoc(docRef, uid, receiptId);
    }

    res.json({ success: true, receiptId });
  } catch (error) {
    console.error('[assistant/confirm-delete]', error);
    res.status(500).json({ error: 'Failed to delete receipt' });
  }
});

/**
 * GET /api/assistant/sessions
 * Lists saved conversations (manual chats + signal alert chats).
 * The read-path sweep is debounced. Messages are omitted; open a row with
 * GET /api/assistant/sessions/:id to load the transcript.
 */
router.get('/sessions', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    await sweepAllMonitorsForRead(uid).catch((error) =>
      console.error('[assistant/sessions] monitor sweep failed:', error),
    );

    const sessions = await listChatSessions(uid);
    const unreadCount = sessions.filter((s) => s.unread).length;
    res.json({ sessions, unreadCount });
  } catch (error) {
    console.error('[assistant/sessions] list failed:', error);
    res.status(500).json({ error: 'Failed to list chat sessions' });
  }
});

/**
 * POST /api/assistant/sessions
 * Body: { kind, title, messages, monitorId?, unread? }
 */
router.post('/sessions', requireAuth, async (req, res) => {
  try {
    const uid = req.user.uid;
    const { kind, title, monitorId, messages, unread } = req.body || {};

    if (!kind || !title?.trim() || !Array.isArray(messages)) {
      return res.status(400).json({ error: 'kind, title, and messages are required' });
    }

    const session = await createChatSession(uid, {
      kind,
      title: title.trim(),
      monitorId: monitorId ?? null,
      messages,
      unread: unread ?? false,
    });

    res.json({ session });
  } catch (error) {
    console.error('[assistant/sessions] create failed:', error);
    res.status(500).json({ error: 'Failed to create chat session' });
  }
});

/**
 * GET /api/assistant/sessions/:id
 */
router.get('/sessions/:id', requireAuth, async (req, res) => {
  try {
    const session = await getChatSession(req.user.uid, req.params.id);
    if (!session) return res.status(404).json({ error: 'Chat session not found' });
    res.json({ session });
  } catch (error) {
    console.error('[assistant/sessions] get failed:', error);
    res.status(500).json({ error: 'Failed to load chat session' });
  }
});

/**
 * PATCH /api/assistant/sessions/:id
 * Body: { title?, messages?, unread? }
 */
router.patch('/sessions/:id', requireAuth, async (req, res) => {
  try {
    const { title, messages, unread } = req.body || {};
    const session = await updateChatSession(req.user.uid, req.params.id, {
      title: typeof title === 'string' ? title.trim() : undefined,
      messages,
      unread,
    });
    if (!session) return res.status(404).json({ error: 'Chat session not found' });
    res.json({ session });
  } catch (error) {
    console.error('[assistant/sessions] update failed:', error);
    res.status(500).json({ error: 'Failed to update chat session' });
  }
});

/**
 * DELETE /api/assistant/sessions/:id
 */
router.delete('/sessions/:id', requireAuth, async (req, res) => {
  try {
    const success = await deleteChatSession(req.user.uid, req.params.id);
    if (!success) return res.status(404).json({ error: 'Chat session not found' });
    res.json({ success: true });
  } catch (error) {
    console.error('[assistant/sessions] delete failed:', error);
    res.status(500).json({ error: 'Failed to delete chat session' });
  }
});

module.exports = router;
