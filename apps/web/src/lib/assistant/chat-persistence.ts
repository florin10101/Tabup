import type { AssistantChatMessage } from './types'

/**
 * The assistant transcript is kept in sessionStorage so it survives navigating
 * to a receipt detail page and back. It is deliberately session-scoped and
 * per-tab: this is ephemeral UI state - durable history lives in Firestore
 * chat_sessions and is browsed from the Chats panel.
 */
const STORAGE_KEY = 'receipt-assistant-session'

export type PersistedChat = {
  messages: AssistantChatMessage[]
  open: boolean
  /** The chat_sessions row this conversation is saved under, if the current
   * turn has already been persisted - carried across a page refresh so the
   * session gets updated in place instead of duplicated. */
  sessionId?: string | null
  /** The signal this conversation is about, if it was opened from an alert
   * chat - carried across a page refresh so the "View signal" link survives. */
  monitorId?: string | null
}

function isChatMessage(value: unknown): value is AssistantChatMessage {
  if (!value || typeof value !== 'object') return false
  const msg = value as Partial<AssistantChatMessage>
  return (
    typeof msg.id === 'string' &&
    (msg.role === 'user' || msg.role === 'assistant') &&
    typeof msg.content === 'string'
  )
}

export function loadPersistedChat(): PersistedChat | null {
  if (typeof window === 'undefined') return null

  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return null

    const parsed = JSON.parse(raw) as Partial<PersistedChat>
    if (!Array.isArray(parsed.messages) || parsed.messages.length === 0) return null
    if (!parsed.messages.every(isChatMessage)) return null

    return {
      messages: parsed.messages,
      open: parsed.open === true,
      sessionId: typeof parsed.sessionId === 'string' ? parsed.sessionId : null,
      monitorId: typeof parsed.monitorId === 'string' ? parsed.monitorId : null,
    }
  } catch {
    // Corrupt or unreadable (e.g. Safari private mode) - start fresh.
    return null
  }
}

export function savePersistedChat(chat: PersistedChat): void {
  if (typeof window === 'undefined') return

  try {
    if (chat.messages.length === 0) {
      window.sessionStorage.removeItem(STORAGE_KEY)
      return
    }
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(chat))
  } catch {
    // Storage full or blocked - persistence is a convenience, so ignore.
  }
}

export function clearPersistedChat(): void {
  if (typeof window === 'undefined') return

  try {
    window.sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    // Ignore.
  }
}
