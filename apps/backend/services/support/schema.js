/**
 * Support ticket schema constants and validation (Firestore port of v0).
 */

const { z } = require('zod');

const TICKET_CATEGORIES = ['receipts', 'forwarding', 'signals', 'account', 'billing', 'other'];
const TICKET_URGENCIES = ['low', 'normal', 'high'];

/** New tickets start as "new"; only "new" tickets can be edited. Close → "closed". */
const TICKET_STATUSES = ['new', 'in_progress', 'closed'];
const EDITABLE_TICKET_STATUS = 'new';
const DEFAULT_TICKET_STATUS = 'new';
const DEFAULT_TICKET_URGENCY = 'normal';
/** Legacy status value kept for reading older Firestore docs. */
const LEGACY_STATUS_MAP = { answered: 'in_progress' };

const SUPPORT_SLA_HOURS = 72;
const MAX_TRANSCRIPT_MESSAGES = 60;
const MAX_ATTACHMENTS = 5;
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const MAX_TICKETS_PER_DAY = 5;
const MAX_UPLOADS_PER_HOUR = 20;

const ACCEPTED_ATTACHMENT_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

const CATEGORY_LABELS = {
  receipts: 'Receipts',
  forwarding: 'Email or text forwarding',
  signals: 'Signals and alerts',
  account: 'Account',
  billing: 'Billing',
  other: 'Something else',
};

const URGENCY_LABELS = {
  low: 'Low',
  normal: 'Normal',
  high: "High, I'm blocked",
};

const STATUS_LABELS = {
  new: 'New',
  in_progress: 'In Progress',
  closed: 'Closed',
};

function normalizeTicketStatus(status) {
  const mapped = LEGACY_STATUS_MAP[status] || status;
  return TICKET_STATUSES.includes(mapped) ? mapped : DEFAULT_TICKET_STATUS;
}

const ticketDraftSchema = z.object({
  subject: z.string().trim().min(1).max(200),
  summary: z.string().trim().min(1).max(4000),
  category: z.enum(TICKET_CATEGORIES),
  urgency: z.enum(TICKET_URGENCIES),
});

const transcriptMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  text: z.string().max(4000),
});

const ticketAttachmentSchema = z.object({
  pathname: z.string().max(300),
  filename: z.string().max(120),
  contentType: z.enum(ACCEPTED_ATTACHMENT_TYPES),
  size: z.number().int().positive().max(MAX_ATTACHMENT_BYTES),
});

const ticketUpdateSchema = ticketDraftSchema.extend({
  attachments: z.array(ticketAttachmentSchema).max(MAX_ATTACHMENTS).optional(),
});

/** Customer follow-up on an existing ticket (text required; images optional). */
const ticketCommentSchema = z.object({
  text: z.string().trim().min(1).max(4000),
  attachments: z.array(ticketAttachmentSchema).max(MAX_ATTACHMENTS).optional(),
});

/** chatSessionId is a Firestore doc id, not a UUID. */
const ticketSubmissionSchema = ticketDraftSchema.extend({
  attachments: z.array(ticketAttachmentSchema).max(MAX_ATTACHMENTS).optional(),
  chatSessionId: z.string().trim().min(1).max(128).nullable().optional(),
  transcript: z.array(transcriptMessageSchema).max(MAX_TRANSCRIPT_MESSAGES).nullable().optional(),
  clientContext: z
    .object({
      path: z.string().max(300).optional(),
      platform: z.string().max(300).optional(),
      viewport: z.string().max(40).optional(),
    })
    .optional(),
});

module.exports = {
  TICKET_CATEGORIES,
  TICKET_URGENCIES,
  TICKET_STATUSES,
  EDITABLE_TICKET_STATUS,
  DEFAULT_TICKET_STATUS,
  DEFAULT_TICKET_URGENCY,
  SUPPORT_SLA_HOURS,
  MAX_TRANSCRIPT_MESSAGES,
  MAX_ATTACHMENTS,
  MAX_ATTACHMENT_BYTES,
  MAX_TICKETS_PER_DAY,
  MAX_UPLOADS_PER_HOUR,
  ACCEPTED_ATTACHMENT_TYPES,
  CATEGORY_LABELS,
  URGENCY_LABELS,
  STATUS_LABELS,
  normalizeTicketStatus,
  ticketDraftSchema,
  transcriptMessageSchema,
  ticketAttachmentSchema,
  ticketUpdateSchema,
  ticketCommentSchema,
  ticketSubmissionSchema,
};
