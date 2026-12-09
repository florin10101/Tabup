/**
 * Support tickets + screenshot attachments API.
 */

const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { auth } = require('../config/firebase');
const multipart = require('../middleware/multipart');
const {
  ticketSubmissionSchema,
  ticketUpdateSchema,
  ticketCommentSchema,
  MAX_TICKETS_PER_DAY,
  MAX_ATTACHMENT_BYTES,
  MAX_UPLOADS_PER_HOUR,
  EDITABLE_TICKET_STATUS,
} = require('../services/support/schema');
const { sanitizeText } = require('../services/support/sanitize');
const { collectDiagnostics } = require('../services/support/diagnostics');
const {
  ownsAttachment,
  readAttachment,
  deleteAttachments,
  countRecentUploads,
  storeUploadedFile,
} = require('../services/support/attachments');
const {
  createTicket,
  listUserTickets,
  findUserTicket,
  findDuplicateTicket,
  countTicketsSince,
  updateTicket,
  closeTicket,
  markEmailSent,
  ticketHasAttachment,
  addTicketComment,
} = require('../services/support/tickets-store');
const { sendTicketEmails, sendTicketChangeEmail } = require('../services/support/ticket-email');

const router = express.Router();

async function resolveUserEmail(req) {
  if (req.user?.email) return req.user.email;
  try {
    const record = await auth.getUser(req.user.uid);
    return record.email || null;
  } catch {
    return null;
  }
}

// ---------- attachments ----------

router.post(
  '/attachments',
  requireAuth,
  multipart.single('file', { fileSize: MAX_ATTACHMENT_BYTES }),
  async (req, res) => {
    try {
      const userId = req.user.uid;
      if (!req.file?.buffer) {
        return res.status(400).json({ error: 'No file provided' });
      }

      const recent = await countRecentUploads(userId);
      if (recent >= MAX_UPLOADS_PER_HOUR) {
        return res
          .status(429)
          .json({ error: "You've uploaded a lot of screenshots. Please try again later." });
      }

      const attachment = await storeUploadedFile(userId, req.file.buffer, req.file.originalname);
      return res.json({ attachment });
    } catch (error) {
      const status = error.status || 500;
      console.error('[support] attachment upload failed:', error.message);
      return res.status(status).json({
        error:
          status === 415 || status === 413
            ? error.message
            : "We couldn't upload that screenshot. Please try again.",
      });
    }
  },
);

router.get('/attachments', requireAuth, async (req, res) => {
  try {
    const userId = req.user.uid;
    const pathname = typeof req.query.pathname === 'string' ? req.query.pathname : null;
    if (!pathname || !ownsAttachment(userId, pathname)) {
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
    console.error('[support] failed to serve attachment:', error.message);
    return res.status(500).json({ error: 'Failed to load screenshot' });
  }
});

router.delete('/attachments', requireAuth, async (req, res) => {
  try {
    const userId = req.user.uid;
    const pathname = typeof req.body?.pathname === 'string' ? req.body.pathname : null;
    if (!pathname || !ownsAttachment(userId, pathname)) {
      return res.status(404).json({ error: 'Not found' });
    }

    if (await ticketHasAttachment(userId, pathname)) {
      return res.status(409).json({ error: 'This screenshot is attached to a ticket.' });
    }

    await deleteAttachments(userId, [pathname]);
    return res.json({ ok: true });
  } catch (error) {
    console.error('[support] failed to delete attachment:', error.message);
    return res.status(500).json({ error: 'Failed to delete screenshot' });
  }
});

// ---------- tickets list / create ----------

router.get('/tickets', requireAuth, async (req, res) => {
  try {
    const tickets = await listUserTickets(req.user.uid, 100);
    return res.json({
      tickets: tickets.map(
        ({ id, number, subject, category, urgency, status, created_at }) => ({
          id,
          number,
          subject,
          category,
          urgency,
          status,
          created_at,
        }),
      ),
    });
  } catch (error) {
    console.error('[support] failed to list tickets:', error.message);
    return res.status(500).json({ error: "We couldn't load your tickets." });
  }
});

router.post('/tickets', requireAuth, async (req, res) => {
  try {
    const userId = req.user.uid;
    const email = await resolveUserEmail(req);
    if (!email) return res.status(401).json({ error: 'Unauthorized' });

    const parsed = ticketSubmissionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ error: 'Please check the subject and summary and try again.' });
    }
    const input = parsed.data;

    const requestedAttachments = input.attachments || [];
    if (requestedAttachments.some((attachment) => !ownsAttachment(userId, attachment.pathname))) {
      return res.status(400).json({ error: "One of the screenshots couldn't be attached." });
    }

    if (input.chatSessionId) {
      const existing = await findDuplicateTicket(userId, input.chatSessionId, input.subject);
      if (existing) {
        return res.json({
          ticket: { number: existing.number, email: existing.contact_email },
          duplicate: true,
        });
      }
    }

    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const recentCount = await countTicketsSince(userId, since);
    if (recentCount >= MAX_TICKETS_PER_DAY) {
      return res.status(429).json({
        error:
          "You've sent several tickets today. Please reply to the confirmation email to add more detail.",
      });
    }

    const transcript = input.transcript
      ? input.transcript.map((m) => ({ role: m.role, text: sanitizeText(m.text) }))
      : null;
    const diagnostics = await collectDiagnostics(userId);

    const loadedAttachments = (
      await Promise.all(
        requestedAttachments.map(async (attachment) => ({
          attachment,
          content: await readAttachment(attachment.pathname),
        })),
      )
    ).flatMap(({ attachment, content }) => (content ? [{ attachment, content }] : []));

    const ticket = await createTicket(userId, {
      subject: input.subject,
      summary: sanitizeText(input.summary),
      category: input.category,
      urgency: input.urgency,
      contact_email: email,
      attachments: loadedAttachments.map(({ attachment }) => attachment),
      chat_session_id: input.chatSessionId ?? null,
      transcript,
      diagnostics: { ...diagnostics, client: input.clientContext || {} },
      client_context: input.clientContext || null,
    });

    const delivered = await sendTicketEmails({
      ticketId: ticket.id,
      number: ticket.number,
      subject: input.subject,
      summary: sanitizeText(input.summary),
      category: input.category,
      urgency: input.urgency,
      userEmail: email,
      userId,
      diagnostics,
      clientContext: input.clientContext,
      transcript,
      attachments: loadedAttachments.map(({ attachment, content }) => ({
        filename: attachment.filename,
        content,
      })),
    });

    if (delivered) {
      await markEmailSent(ticket.id).catch(() => {});
    }

    return res.json({ ticket: { number: ticket.number, email } });
  } catch (error) {
    console.error('[support] failed to create ticket:', error.message);
    return res.status(500).json({ error: "We couldn't save your ticket. Please try again." });
  }
});

// ---------- ticket by id ----------

router.get('/tickets/:id', requireAuth, async (req, res) => {
  try {
    const ticket = await findUserTicket(req.user.uid, { ticketId: req.params.id });
    if (!ticket) return res.status(404).json({ error: 'Ticket not found' });
    return res.json({
      ticket: {
        id: ticket.id,
        number: ticket.number,
        subject: ticket.subject,
        summary: ticket.summary,
        category: ticket.category,
        urgency: ticket.urgency,
        status: ticket.status,
        contact_email: ticket.contact_email,
        created_at: ticket.created_at,
        attachments: ticket.attachments,
        comments: (ticket.comments || []).map((entry) => ({
          id: entry.id,
          text: entry.text,
          author_role: entry.author_role,
          attachments: entry.attachments || [],
          created_at: entry.created_at,
        })),
      },
    });
  } catch (error) {
    console.error('[support] failed to get ticket:', error.message);
    return res.status(500).json({ error: "We couldn't load this ticket." });
  }
});

/** Customer follow-up (text + optional screenshots). */
router.post('/tickets/:id/comments', requireAuth, async (req, res) => {
  try {
    const userId = req.user.uid;
    const email = await resolveUserEmail(req);
    const parsed = ticketCommentSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Please write a short update and try again.' });
    }

    const text = sanitizeText(parsed.data.text);
    const attachments = parsed.data.attachments || [];
    if (attachments.some((attachment) => !ownsAttachment(userId, attachment.pathname))) {
      return res.status(400).json({ error: "One of the screenshots couldn't be attached." });
    }

    const current = await findUserTicket(userId, { ticketId: req.params.id });
    if (!current) return res.status(404).json({ error: 'Ticket not found' });
    if (current.status === 'closed') {
      return res.status(409).json({
        error: "This ticket is closed, so it can't receive updates. Start a new ticket if you need more help.",
      });
    }

    const ticket = await addTicketComment(req.params.id, {
      text,
      attachments,
      author_uid: userId,
      author_email: email || current.contact_email,
      author_role: 'user',
      requireOpen: true,
      reopenIfAnswered: true,
    });
    if (!ticket) return res.status(404).json({ error: 'Ticket not found' });

    await sendTicketChangeEmail({
      kind: 'reply',
      number: current.number,
      subject: current.subject,
      summary: text,
      category: current.category,
      urgency: current.urgency,
      userEmail: email || current.contact_email,
      attachmentCount: attachments.length,
    });

    return res.status(201).json({
      ticket: {
        id: ticket.id,
        number: ticket.number,
        subject: ticket.subject,
        summary: ticket.summary,
        category: ticket.category,
        urgency: ticket.urgency,
        status: ticket.status,
        contact_email: ticket.contact_email,
        created_at: ticket.created_at,
        attachments: ticket.attachments,
        comments: (ticket.comments || []).map((entry) => ({
          id: entry.id,
          text: entry.text,
          author_role: entry.author_role,
          attachments: entry.attachments || [],
          created_at: entry.created_at,
        })),
      },
    });
  } catch (error) {
    if (error.status === 400 || error.status === 409) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error('[support] failed to add ticket update:', error.message);
    return res.status(500).json({ error: "We couldn't send your update. Please try again." });
  }
});

router.patch('/tickets/:id', requireAuth, async (req, res) => {
  try {
    const userId = req.user.uid;
    const email = await resolveUserEmail(req);
    const parsed = ticketUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ error: 'Please check the subject and summary and try again.' });
    }
    const next = { ...parsed.data, summary: sanitizeText(parsed.data.summary) };
    if (next.attachments?.some((attachment) => !ownsAttachment(userId, attachment.pathname))) {
      return res.status(400).json({ error: "One of the screenshots couldn't be attached." });
    }

    const current = await findUserTicket(userId, { ticketId: req.params.id });
    if (!current) return res.status(404).json({ error: 'Ticket not found' });
    if (current.status !== EDITABLE_TICKET_STATUS) {
      return res.status(409).json({
        error:
          "This ticket is already in progress, so it can't be edited. Send an update from My tickets or reply to our email.",
      });
    }

    const currentAttachments = current.attachments || [];
    const keptPathnames = new Set(
      (next.attachments ?? currentAttachments).map((attachment) => attachment.pathname),
    );
    const removedPathnames = currentAttachments
      .map((attachment) => attachment.pathname)
      .filter((pathname) => !keptPathnames.has(pathname));
    const attachmentsChanged =
      next.attachments !== undefined &&
      (next.attachments.length !== currentAttachments.length ||
        next.attachments.some(
          (attachment) =>
            !currentAttachments.some((entry) => entry.pathname === attachment.pathname),
        ));

    const changed =
      current.subject !== next.subject ||
      current.summary !== next.summary ||
      current.category !== next.category ||
      current.urgency !== next.urgency ||
      attachmentsChanged;
    if (!changed) return res.json({ ok: true });

    await updateTicket(userId, req.params.id, next);
    await deleteAttachments(userId, removedPathnames);

    await sendTicketChangeEmail({
      kind: 'updated',
      number: current.number,
      subject: next.subject,
      summary: next.summary,
      category: next.category,
      urgency: next.urgency,
      userEmail: email || current.contact_email,
    });

    return res.json({ ok: true });
  } catch (error) {
    if (error.code === 'not_editable') {
      return res.status(409).json({
        error:
          "This ticket is already in progress, so it can't be edited. Send an update from My tickets or reply to our email.",
      });
    }
    console.error('[support] failed to update ticket:', error.message);
    return res.status(500).json({ error: "We couldn't save your changes. Please try again." });
  }
});

/** POST closes the ticket (never deleted). */
router.post('/tickets/:id', requireAuth, async (req, res) => {
  try {
    const userId = req.user.uid;
    const email = await resolveUserEmail(req);
    const current = await findUserTicket(userId, { ticketId: req.params.id });
    if (!current) return res.status(404).json({ error: 'Ticket not found' });
    if (current.status === 'closed') return res.json({ ok: true });

    await closeTicket(userId, req.params.id);

    await sendTicketChangeEmail({
      kind: 'closed',
      number: current.number,
      subject: current.subject,
      summary: current.summary,
      category: current.category,
      urgency: current.urgency,
      userEmail: email || current.contact_email,
    });

    return res.json({ ok: true });
  } catch (error) {
    console.error('[support] failed to close ticket:', error.message);
    return res.status(500).json({ error: "We couldn't close this ticket. Please try again." });
  }
});

module.exports = router;
