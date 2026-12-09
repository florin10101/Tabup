/**
 * Purpose-tag helpers used by the signal review UI. Tagging itself runs on
 * the API (`backfillTagsRequest`); this only decides which receipts still
 * need tags.
 */

import type { MonitorLineItem, MonitorReceipt } from "./use-monitors"

function itemNeedsTags(item: MonitorLineItem): boolean {
  return !item.isDiscount && Boolean(item.name?.trim()) && !(item.purposeTags && item.purposeTags.length > 0)
}

export function needsPurposeTags(receipt: MonitorReceipt): boolean {
  return (receipt.line_items ?? []).some(itemNeedsTags)
}
