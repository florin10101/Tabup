/** A receipt as returned by the `showReceipts` tool. */

import type { AssistantReceipt } from '@/lib/assistant/types'

export type { AssistantReceipt }

export function receiptFileUrl(pathname: string): string {
  return `/api/receipts/file?pathname=${encodeURIComponent(pathname)}`
}

export function isPdfPath(pathname: string | null | undefined): boolean {
  return Boolean(pathname?.toLowerCase().endsWith('.pdf'))
}

const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export function formatAmount(value: number | null | undefined): string {
  if (typeof value !== 'number' || Number.isNaN(value)) return '-'
  return currency.format(value)
}

export function formatCardDay(date: string | null | undefined): string {
  if (!date) return '-'
  const [year, month, day] = date.split('T')[0].split('-').map(Number)
  if (!year || !month || !day) return '-'
  const parsed = new Date(year, month - 1, day)
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(year === new Date().getFullYear() ? {} : { year: 'numeric' }),
  })
}

export function formatShortDay(date: string | null | undefined): string {
  if (!date) return '-'
  const [year, month, day] = date.split('T')[0].split('-').map(Number)
  if (!year || !month || !day) return '-'
  return new Date(year, month - 1, day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}
