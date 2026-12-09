export interface TaggedExpense {
  id?: string
  vendor_name?: string | null
  group_id?: string | null
  tags?: string[] | null
}

interface RankContext {
  /** The expense being tagged; its own tags are not counted as evidence. */
  expenseId?: string
  vendorName?: string | null
  groupId?: string | null
}

interface TagScore {
  label: string
  vendorUses: number
  groupUses: number
  totalUses: number
}

const normalize = (value: string) => value.trim().toLowerCase()

/**
 * Ranks tags already used on other expenses by how relevant they are to the
 * one being tagged: same vendor first, then same group, then overall use.
 */
export function rankTagSuggestions(expenses: TaggedExpense[], context: RankContext = {}): string[] {
  const vendor = context.vendorName ? normalize(context.vendorName) : ""
  const scores = new Map<string, TagScore>()

  for (const expense of expenses) {
    if (context.expenseId && expense.id === context.expenseId) continue
    const sameVendor = Boolean(vendor) && normalize(expense.vendor_name ?? "") === vendor
    const sameGroup = Boolean(context.groupId) && expense.group_id === context.groupId

    for (const tag of expense.tags ?? []) {
      const key = normalize(tag)
      if (!key) continue
      const score = scores.get(key) ?? { label: tag, vendorUses: 0, groupUses: 0, totalUses: 0 }
      score.totalUses += 1
      if (sameVendor) score.vendorUses += 1
      if (sameGroup) score.groupUses += 1
      scores.set(key, score)
    }
  }

  return Array.from(scores.values())
    .sort(
      (a, b) =>
        b.vendorUses - a.vendorUses ||
        b.groupUses - a.groupUses ||
        b.totalUses - a.totalUses ||
        a.label.localeCompare(b.label),
    )
    .map((score) => score.label)
}
