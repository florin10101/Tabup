import { auth } from '@/lib/firebase'

export async function getAssistantAuthHeaders(includeJson = true): Promise<Record<string, string>> {
  const token = await auth.currentUser?.getIdToken()
  if (!token) throw new Error('You must be signed in to use the assistant')
  return {
    Authorization: `Bearer ${token}`,
    'X-Receiptly-Client': 'web',
    ...(includeJson ? { 'Content-Type': 'application/json' } : {}),
  }
}

export async function confirmDeleteReceiptRequest(receiptId: string) {
  const headers = await getAssistantAuthHeaders()
  const response = await fetch('/api/assistant/confirm-delete', {
    method: 'POST',
    headers,
    body: JSON.stringify({ receiptId }),
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new Error(body.error || 'Failed to delete receipt')
  }
  return response.json()
}
