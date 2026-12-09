import { mutate as globalMutate } from 'swr'
import { revalidateMonitors } from '@/lib/monitors/use-monitors'
import type { AssistantToolInvocation } from './types'

export type ReceiptChangeAction = 'updated' | 'deleted' | 'created'

export type ReceiptChangeEvent = {
  receiptId: string
  action: ReceiptChangeAction
}

const RECEIPT_WRITE_TOOLS = new Set([
  'createManualEntry',
  'createMileageEntry',
  'createReceiptFromAttachment',
  'attachFileToReceipt',
  'updateReceipt',
  'updateReceiptLineItems',
  'assignCategory',
  'assignGroup',
  'confirmDeleteReceipt',
])

type Listener = (event: ReceiptChangeEvent) => void

const listeners = new Set<Listener>()

/**
 * Receipts the user just deleted. A list refetch that started before the
 * delete was saved can still include them, so they stay hidden until a
 * fetch that started after the save. Cleared immediately if the delete fails,
 * which lets a later restore from Recently Deleted show the same id.
 */
const hiddenReceiptIds = new Set<string>()
const removedReceipts = new Map<string, { id: string }>()
/** Set once the delete request succeeds. Fetches that started earlier stay hidden. */
const deleteConfirmedAt = new Map<string, number>()

export function isReceiptHidden(receiptId: string) {
  return hiddenReceiptIds.has(receiptId)
}

function isActiveReceiptListKey(key: unknown): boolean {
  if (typeof key !== 'string') return false
  if (key === '/api/receipts') return true
  if (!key.startsWith('/api/receipts?')) return false
  const params = new URLSearchParams(key.slice(key.indexOf('?') + 1))
  if (params.has('id')) return false
  const trash = params.get('trash')
  return trash !== '1' && trash !== 'true'
}

function withoutReceipt(current: unknown, receiptId: string) {
  if (!Array.isArray(current)) return current
  return current.filter((receipt) => !receipt || typeof receipt !== 'object' || receipt.id !== receiptId)
}

function withReceipt(current: unknown, receipt: { id: string }) {
  if (!Array.isArray(current)) return current
  if (current.some((row) => row && typeof row === 'object' && row.id === receipt.id)) return current
  return [receipt, ...current]
}

function rememberRemoved(current: unknown, receiptId: string) {
  if (!Array.isArray(current)) return
  const existing = current.find((row) => row && typeof row === 'object' && row.id === receiptId)
  if (existing && typeof existing === 'object') removedReceipts.set(receiptId, existing)
}

/** Drop a receipt from cached activity lists immediately. */
export function removeReceiptFromLists(receiptId: string) {
  if (!receiptId) return
  hiddenReceiptIds.add(receiptId)
  void globalMutate(isActiveReceiptListKey, (current: unknown) => {
    rememberRemoved(current, receiptId)
    return withoutReceipt(current, receiptId)
  }, { revalidate: false })
}

/**
 * Put a receipt back after a delete request fails.
 * Uses the list row captured at removal when the caller only has an id.
 */
export function restoreReceiptInLists(receipt: { id: string }) {
  if (!receipt?.id) return
  hiddenReceiptIds.delete(receipt.id)
  deleteConfirmedAt.delete(receipt.id)
  const saved = removedReceipts.get(receipt.id)
  removedReceipts.delete(receipt.id)
  const row = saved ?? receipt
  const canInsert = saved !== undefined || Object.keys(receipt).some((key) => key !== 'id')
  if (!canInsert) {
    void revalidateReceipts()
    return
  }
  void globalMutate(isActiveReceiptListKey, (current: unknown) => withReceipt(current, row), {
    revalidate: false,
  })
}

/**
 * The delete is saved. Keep the row hidden until a list fetch that started
 * after this moment arrives, so a deduped refetch from before the delete
 * cannot put the expense back.
 */
export async function commitDeletedReceipt(receiptId: string) {
  if (receiptId) deleteConfirmedAt.set(receiptId, Date.now())
  await revalidateReceipts()
}

/** Apply a list fetch. Requests that started before the delete was saved do not unhide. */
export function noteReceiptListFetch(list: unknown, fetchedAt: number) {
  if (!Array.isArray(list)) return
  for (const [receiptId, confirmedAt] of deleteConfirmedAt) {
    if (fetchedAt < confirmedAt) continue
    deleteConfirmedAt.delete(receiptId)
    hiddenReceiptIds.delete(receiptId)
    removedReceipts.delete(receiptId)
  }
}

/** Revalidate home-page (and any other) SWR receipt lists. */
export function revalidateReceipts() {
  return globalMutate(
    (key) => typeof key === 'string' && (key === '/api/receipts' || key.startsWith('/api/receipts?')),
  )
}

export function notifyReceiptChanged(receiptId: string, action: ReceiptChangeAction = 'updated') {
  if (!receiptId) return
  const event: ReceiptChangeEvent = { receiptId, action }
  for (const listener of listeners) {
    try {
      listener(event)
    } catch (err) {
      console.error('[receipt-sync] listener failed:', err)
    }
  }
  revalidateReceipts()
  // Budget Signal spend/scope depends on receipts - keep lists in sync.
  revalidateMonitors()
}

export function subscribeToReceiptChanges(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Scan assistant tool results and broadcast any successful receipt mutations. */
export function notifyReceiptChangesFromTools(toolInvocations: AssistantToolInvocation[]) {
  for (const invocation of toolInvocations) {
    if (!RECEIPT_WRITE_TOOLS.has(invocation.toolName)) continue
    const output = invocation.output as
      | { success?: boolean; receiptId?: string }
      | null
      | undefined
    if (!output || output.success === false || !output.receiptId) continue

    const action: ReceiptChangeAction =
      invocation.toolName === 'confirmDeleteReceipt'
        ? 'deleted'
        : invocation.toolName.startsWith('create')
          ? 'created'
          : 'updated'

    notifyReceiptChanged(output.receiptId, action)
  }
}
