import useSWR, { mutate } from 'swr'
import { getAssistantAuthHeaders } from '@/lib/assistant/receipt-actions'
import type {
  TicketAttachment,
  TicketCategory,
  TicketDraft,
  TicketStatus,
  TicketUrgency,
} from '@/lib/support/schema'
import { STATUS_LABELS } from '@/lib/support/schema'

export type { TicketStatus }
export { STATUS_LABELS }

export const STATUS_HINTS: Record<TicketStatus, string> = {
  new: "We've received it and will reply by email. You can edit it or send an update below.",
  in_progress: 'Our team is working on it. Send an update below if you have more to add.',
  closed: 'This ticket is resolved. Start a new one if the problem comes back.',
}

export interface TicketListItem {
  id: string
  number: number
  subject: string
  category: TicketCategory
  urgency: TicketUrgency
  status: TicketStatus
  created_at: string
}

export interface TicketComment {
  id: string | null
  text: string
  author_role: 'user' | 'admin'
  attachments: TicketAttachment[]
  created_at: string | null
}

export interface TicketDetail extends TicketListItem {
  summary: string
  contact_email: string
  attachments: TicketAttachment[]
  comments: TicketComment[]
}

const LIST_KEY = '/api/support/tickets'

type RequestError = Error & { status?: number }

async function authedRequest(url: string, init?: RequestInit) {
  const headers = await getAssistantAuthHeaders(Boolean(init?.body))
  const response = await fetch(url, {
    ...init,
    headers: { ...headers, ...(init?.headers || {}) },
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    const error = new Error(body.error || 'Request failed') as RequestError
    error.status = response.status
    throw error
  }
  return response.json().catch(() => ({}))
}

const authedFetch = (url: string) => authedRequest(url)

export function useTickets() {
  const { data, error, isLoading } = useSWR<{ tickets: TicketListItem[] }>(LIST_KEY, authedFetch, {
    revalidateOnFocus: true,
  })
  return { tickets: data?.tickets ?? [], error, isLoading }
}

export function useTicket(id: string) {
  const { data, error, isLoading } = useSWR<{ ticket: TicketDetail }>(
    `${LIST_KEY}/${id}`,
    authedFetch,
    { revalidateOnFocus: true },
  )
  return { ticket: data?.ticket, error: error as RequestError | undefined, isLoading }
}

export async function updateTicket(
  id: string,
  draft: TicketDraft & { attachments?: TicketAttachment[] },
) {
  await authedRequest(`${LIST_KEY}/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(draft),
  })
  await Promise.all([mutate(`${LIST_KEY}/${id}`), mutate(LIST_KEY)])
}

export async function refreshTicket(id: string) {
  await Promise.all([mutate(`${LIST_KEY}/${id}`), mutate(LIST_KEY)])
}

/** Tickets are never deleted, only closed. */
export async function closeTicket(id: string) {
  await authedRequest(`${LIST_KEY}/${id}`, { method: 'POST' })
  await refreshTicket(id)
}

export async function sendTicketUpdate(
  id: string,
  input: { text: string; attachments?: TicketAttachment[] },
) {
  await authedRequest(`${LIST_KEY}/${id}/comments`, {
    method: 'POST',
    body: JSON.stringify(input),
  })
  await refreshTicket(id)
}
