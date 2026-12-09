import useSWR from 'swr'
import { auth } from '@/lib/firebase'
import { useMonitorReceipts } from '@/lib/monitors/use-monitors'
import { budgetChips } from '@/lib/monitors/engine'
import type { BudgetMonitorConfig, DateMonitorConfig, MonitorRow } from '@/lib/monitors/types'
import type { AssistantPageContext } from '@/lib/assistant/types'

interface ReceiptSummary {
  vendor_name: string | null
  total_amount: number | null
  tags: string[] | null
}

async function fetchReceiptSummary(url: string): Promise<ReceiptSummary | null> {
  const token = await auth.currentUser?.getIdToken()
  if (!token) return null
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
  if (!response.ok) return null
  const data = await response.json()
  return data.receipts?.[0] ?? data[0] ?? null
}

/** Keeps a vendor or label short enough to read as a single-line suggestion. */
function shorten(text: string, max = 28): string {
  const trimmed = text.trim()
  return trimmed.length > max ? `${trimmed.slice(0, max - 1).trimEnd()}…` : trimmed
}

function formatMoney(amount: number): string {
  return `$${Number.isInteger(amount) ? amount : amount.toFixed(2)}`
}

function receiptSuggestions(receipt: ReceiptSummary): string[] | null {
  const tags = (receipt.tags ?? []).filter(Boolean)
  if (tags.includes('Mileage Entry')) {
    return [
      'How many miles have I logged this year?',
      'Change the miles on this trip',
      "What's my mileage deduction so far this year?",
    ]
  }

  const vendor = receipt.vendor_name?.trim()
  if (!vendor) return null
  const name = shorten(vendor)
  const customTag = tags.find((tag) => tag !== 'Mileage Entry')
  return [
    `What did I buy at ${name}?`,
    `How much have I spent at ${name} in total?`,
    customTag ? `Show my other ${shorten(customTag, 20)} expenses` : 'Add a tag to this expense',
  ]
}

function budgetSuggestions(monitor: MonitorRow, spent: number): string[] {
  const config = monitor.config as BudgetMonitorConfig
  const chips = budgetChips(config)
  const topic = chips[0]?.value ? shorten(chips[0].value.toLowerCase(), 24) : null
  const hasLimit = !config.trackOnly && (config.amount ?? 0) > 0

  if (!hasLimit) {
    return [
      topic ? `What's my biggest ${topic} expense?` : "What's my biggest expense here?",
      topic ? `How does my ${topic} spending compare to last month?` : 'How does this compare to last month?',
      topic ? `Alert me when ${topic} spending passes a limit` : 'Alert me when this spending passes a limit',
    ]
  }

  const limit = `${formatMoney(config.amount)} ${config.period} limit`
  return [
    spent >= config.amount ? `I'm over my ${limit}. What put me over?` : `How close am I to my ${limit}?`,
    topic ? `What's driving my ${topic} spending?` : "What's driving this spending?",
    'Change the limit on this signal',
  ]
}

function reminderSuggestions(monitor: MonitorRow): string[] {
  const config = monitor.config as DateMonitorConfig
  const vendor = config.vendorName?.trim() ? shorten(config.vendorName) : null
  const days = config.reminderDaysBefore ?? 0
  return [
    vendor ? `How much have I spent at ${vendor}?` : 'Which of my expenses is this related to?',
    days > 0 ? `Remind me earlier than ${days} ${days === 1 ? 'day' : 'days'} before` : 'Remind me a few days before',
    config.recurrence
      ? vendor
        ? `Has what I pay ${vendor} changed over time?`
        : 'Has what I pay for this changed over time?'
      : 'Move this reminder to another date',
  ]
}

/** Suggestions drawn from the expense or signal the assistant was opened on, so
 * they read as questions about that record instead of generic prompts.
 *
 * Returns `undefined` while the record is loading (show nothing rather than
 * flashing generic text), `null` when this page has no record-specific
 * suggestions or the record couldn't be read (fall back to the static copy),
 * and the tailored list otherwise. */
export function useContextualSuggestions(
  pageContext: AssistantPageContext,
): string[] | null | undefined {
  const receiptId = pageContext.type === 'receipt' ? pageContext.id : null
  const signalId = pageContext.type === 'signal' ? pageContext.id : null
  const receipt = useSWR(receiptId ? `/api/receipts?id=${receiptId}` : null, fetchReceiptSummary, {
    revalidateOnFocus: false,
  })
  const signal = useMonitorReceipts(signalId, null)

  if (receiptId) {
    if (receipt.isLoading) return undefined
    return receipt.data ? receiptSuggestions(receipt.data) : null
  }
  if (signalId) {
    if (signal.isLoading && !signal.monitor) return undefined
    if (!signal.monitor) return null
    return signal.monitor.type === 'budget'
      ? budgetSuggestions(signal.monitor, signal.spent)
      : reminderSuggestions(signal.monitor)
  }
  return null
}
