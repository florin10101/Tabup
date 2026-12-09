import { getAssistantAuthHeaders } from '@/lib/assistant/receipt-actions'
import {
  ACCEPTED_ATTACHMENT_TYPES,
  MAX_ATTACHMENT_BYTES,
  type TicketAttachment,
} from '@/lib/support/schema'

const ENDPOINT = '/api/support/attachments'

/** Returns a user-facing reason the file can't be attached, or null if it can. */
export function validateAttachmentFile(file: File): string | null {
  if (!(ACCEPTED_ATTACHMENT_TYPES as readonly string[]).includes(file.type)) {
    return 'Only PNG, JPEG, WebP, or GIF images can be attached.'
  }
  if (file.size > MAX_ATTACHMENT_BYTES) return 'Screenshots must be under 5 MB.'
  return null
}

export async function uploadAttachment(file: File): Promise<TicketAttachment> {
  const headers = await getAssistantAuthHeaders(false)
  const form = new FormData()
  form.append('file', file)
  const response = await fetch(ENDPOINT, { method: 'POST', headers, body: form })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.error || "We couldn't upload that screenshot.")
  return body.attachment as TicketAttachment
}

export async function removeAttachment(pathname: string): Promise<void> {
  try {
    const headers = await getAssistantAuthHeaders()
    await fetch(ENDPOINT, {
      method: 'DELETE',
      headers,
      body: JSON.stringify({ pathname }),
    })
  } catch {
    /* best-effort cleanup */
  }
}

export async function fetchAttachmentBlob(pathname: string): Promise<Blob> {
  const headers = await getAssistantAuthHeaders(false)
  const response = await fetch(`${ENDPOINT}?pathname=${encodeURIComponent(pathname)}`, {
    headers,
  })
  if (!response.ok) throw new Error('Failed to load screenshot')
  return response.blob()
}
