export const UNGROUPED = "__ungrouped__"

/** `created_at` orders by when the expense was added; `receipt_date` by the date on the receipt. */
export type ActivitySort = "created_at" | "receipt_date"

export const SORT_OPTIONS: { value: ActivitySort; label: string; description: string }[] = [
  { value: "receipt_date", label: "Receipt date", description: "Newest purchases first" },
  { value: "created_at", label: "Date added", description: "Newest additions first" },
]

export interface ActivityFilters {
  /** Lower-cased, trimmed vendor names. */
  vendors: string[]
  /** Group ids, or `UNGROUPED` for expenses that belong to no group. */
  groups: string[]
  tags: string[]
}

export const EMPTY_FILTERS: ActivityFilters = { vendors: [], groups: [], tags: [] }

interface FilterableReceipt {
  vendor_name: string | null
  group_id: string | null
  tags: string[] | null
}

export function vendorKey(vendorName: string | null): string {
  return (vendorName ?? "").trim().toLowerCase()
}

export function countActiveFilters(filters: ActivityFilters): number {
  return filters.vendors.length + filters.groups.length + filters.tags.length
}

/** A value matches within a category if it matches any selection; categories are combined with AND. */
export function receiptMatchesFilters(receipt: FilterableReceipt, filters: ActivityFilters): boolean {
  if (filters.vendors.length > 0 && !filters.vendors.includes(vendorKey(receipt.vendor_name))) return false

  if (filters.groups.length > 0) {
    const groupValue = receipt.group_id ?? UNGROUPED
    if (!filters.groups.includes(groupValue)) return false
  }

  if (filters.tags.length > 0) {
    const receiptTags = receipt.tags ?? []
    if (!filters.tags.some((tag) => receiptTags.includes(tag))) return false
  }

  return true
}

export interface FilterOption {
  value: string
  label: string
  count: number
}

/** Builds the selectable vendors and tags from the receipts, most frequent first. */
export function buildFilterOptions(receipts: FilterableReceipt[]): { vendors: FilterOption[]; tags: FilterOption[] } {
  const vendors = new Map<string, FilterOption>()
  const tags = new Map<string, FilterOption>()

  for (const receipt of receipts) {
    const key = vendorKey(receipt.vendor_name)
    if (key) {
      const existing = vendors.get(key)
      if (existing) existing.count += 1
      else vendors.set(key, { value: key, label: receipt.vendor_name!.trim(), count: 1 })
    }

    for (const tag of receipt.tags ?? []) {
      const existing = tags.get(tag)
      if (existing) existing.count += 1
      else tags.set(tag, { value: tag, label: tag, count: 1 })
    }
  }

  const byCount = (a: FilterOption, b: FilterOption) => b.count - a.count || a.label.localeCompare(b.label)
  return {
    vendors: [...vendors.values()].sort(byCount),
    tags: [...tags.values()].sort(byCount),
  }
}
