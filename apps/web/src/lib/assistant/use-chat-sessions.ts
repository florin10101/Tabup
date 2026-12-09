/**
 * Client-side SWR hooks for chat sessions (the collapsible chats panel).
 * Mirrors the auth-aware fetcher pattern in lib/monitors/use-monitors.ts.
 */

import useSWR, { mutate as globalMutate } from 'swr'
import { useCallback } from 'react'
import { auth } from '@/lib/firebase'
import type { AssistantChatMessage, ChatSessionKind, ChatSessionRow } from './types'

/** Revalidate the sessions list from anywhere - called after the assistant
 * hook saves a turn, or after a monitor fires and creates an alert chat. */
export function revalidateChatSessions() {
  globalMutate('/api/assistant/sessions')
}

async function authedFetch(url: string, options: RequestInit = {}) {
  const token = await auth.currentUser?.getIdToken()
  if (!token) throw new Error('Not authenticated')

  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
  })

  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new Error(body.error || 'Request failed')
  }

  return response.json()
}

export function useChatSessions(enabled: boolean) {
  const fetcher = useCallback((url: string) => authedFetch(url), [])
  const { data, error, isLoading, mutate } = useSWR<{ sessions: ChatSessionRow[]; unreadCount: number }>(
    enabled ? '/api/assistant/sessions' : null,
    fetcher,
    { revalidateOnFocus: true, dedupingInterval: 2000, refreshInterval: 30000 },
  )

  return {
    sessions: data?.sessions ?? [],
    unreadCount: data?.unreadCount ?? 0,
    isLoading,
    error,
    mutate,
  }
}

export async function createChatSessionRequest(input: {
  kind: ChatSessionKind
  title: string
  monitorId?: string | null
  messages: AssistantChatMessage[]
  unread?: boolean
}): Promise<{ session: ChatSessionRow }> {
  return authedFetch('/api/assistant/sessions', { method: 'POST', body: JSON.stringify(input) })
}

export async function updateChatSessionRequest(input: {
  id: string
  title?: string
  messages?: AssistantChatMessage[]
  unread?: boolean
}): Promise<{ session: ChatSessionRow }> {
  const { id, ...updates } = input
  return authedFetch(`/api/assistant/sessions/${id}`, { method: 'PATCH', body: JSON.stringify(updates) })
}

export async function deleteChatSessionRequest(id: string) {
  return authedFetch(`/api/assistant/sessions/${id}`, { method: 'DELETE' })
}

export async function getChatSessionRequest(id: string): Promise<{ session: ChatSessionRow }> {
  return authedFetch(`/api/assistant/sessions/${id}`)
}

export async function markChatSessionReadRequest(id: string) {
  return authedFetch(`/api/assistant/sessions/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ unread: false }),
  })
}
