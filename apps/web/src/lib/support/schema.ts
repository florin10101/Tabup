export const TICKET_CATEGORIES = ['receipts', 'forwarding', 'signals', 'account', 'billing', 'other'] as const
export const TICKET_URGENCIES = ['low', 'normal', 'high'] as const
export const TICKET_STATUSES = ['new', 'in_progress', 'closed'] as const

export const DEFAULT_TICKET_URGENCY = 'normal' as const
export const SUPPORT_SLA_HOURS = 72

export const MAX_TRANSCRIPT_MESSAGES = 60
export const ACCEPTED_ATTACHMENT_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const
export const MAX_ATTACHMENTS = 5
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024

export type TicketCategory = (typeof TICKET_CATEGORIES)[number]
export type TicketUrgency = (typeof TICKET_URGENCIES)[number]
export type TicketStatus = (typeof TICKET_STATUSES)[number]

export const CATEGORY_LABELS: Record<TicketCategory, string> = {
  receipts: 'Receipts',
  forwarding: 'Email or text forwarding',
  signals: 'Signals and alerts',
  account: 'Account',
  billing: 'Billing',
  other: 'Something else',
}

export const URGENCY_LABELS: Record<TicketUrgency, string> = {
  low: 'Low',
  normal: 'Normal',
  high: "High, I'm blocked",
}

export const STATUS_LABELS: Record<TicketStatus, string> = {
  new: 'New',
  in_progress: 'In Progress',
  closed: 'Closed',
}

/** Map legacy Firestore values onto the current status set. */
export function normalizeTicketStatus(status: string | null | undefined): TicketStatus {
  if (status === 'answered') return 'in_progress'
  if ((TICKET_STATUSES as readonly string[]).includes(status || '')) {
    return status as TicketStatus
  }
  return 'new'
}

export type TicketDraft = {
  subject: string
  summary: string
  category: TicketCategory
  urgency: TicketUrgency
}

export type TranscriptMessage = {
  role: 'user' | 'assistant'
  text: string
}

export type TicketAttachment = {
  pathname: string
  filename: string
  contentType: (typeof ACCEPTED_ATTACHMENT_TYPES)[number]
  size: number
}
