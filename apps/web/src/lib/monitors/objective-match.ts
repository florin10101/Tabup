/**
 * Instant objective matching
 *
 * Compares a resolved objective profile (purpose tags + keywords) with the
 * tags already stored on each line item. No model calls, so a signal can match
 * every receipt in a window at once. Items the tags cannot place are reported
 * as "unclear" so the user can optionally have the model take a closer look.
 */

import { hasSpecificPurposeTag } from "@/lib/purpose-tags"
import { containsTerm, objectiveItemsForReceipt, type ObjectiveItem } from "./engine"
import type { MonitorReceipt } from "./use-monitors"
import type { ObjectiveProfile } from "./types"

export interface InstantMatch {
  item: ObjectiveItem
  verdict: "likely" | "maybe"
  reason: string
}

export interface ReceiptMatchResult {
  matches: InstantMatch[]
  /** Items no tag or keyword placed either way. */
  unclear: ObjectiveItem[]
}

function firstTerm(profile: ObjectiveProfile, haystacks: string[]): string | null {
  for (const term of profile.terms) {
    if (haystacks.some((text) => containsTerm(text, term))) return term
  }
  return null
}

function receiptContext(receipt: MonitorReceipt): string[] {
  return [receipt.vendor_name, receipt.category, ...(receipt.tags ?? [])]
    .filter((value): value is string => Boolean(value))
    .map((value) => value.toLowerCase())
}

function fnv1a(value: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, "0")
}

export function matchReceipt(profile: ObjectiveProfile, receipt: MonitorReceipt): ReceiptMatchResult {
  const matches: InstantMatch[] = []
  const unclear: ObjectiveItem[] = []
  const context = receiptContext(receipt)
  const vendor = receipt.vendor_name?.trim() ?? ""
  const vendorHit = vendor !== "" && (profile.vendors ?? []).some((name) => containsTerm(vendor.toLowerCase(), name))

  for (const item of objectiveItemsForReceipt(receipt)) {
    const tagHit = item.purposeTags.find((tag) => profile.tags.includes(tag))
    const termHit = firstTerm(profile, [item.name.toLowerCase(), ...item.categoryTags.map((tag) => tag.toLowerCase())])

    if (tagHit) {
      const parts = [`Tagged ${tagHit}`]
      if (termHit) parts.push(`mentions "${termHit}"`)
      if (vendorHit) parts.push(`bought at ${vendor}`)
      matches.push({ item, verdict: "likely", reason: parts.join("; ") })
    } else if (termHit) {
      matches.push({
        item,
        verdict: vendorHit ? "likely" : "maybe",
        reason: vendorHit ? `Mentions "${termHit}"; bought at ${vendor}` : `Mentions "${termHit}"`,
      })
    } else if (!hasSpecificPurposeTag(item.purposeTags)) {
      const contextHit = firstTerm(profile, context)
      if (vendorHit) matches.push({ item, verdict: "maybe", reason: `Bought at ${vendor}` })
      else if (contextHit) matches.push({ item, verdict: "maybe", reason: `Receipt mentions "${contextHit}"` })
      else unclear.push(item)
    }
  }
  return { matches, unclear }
}

/** Changes whenever the profile or anything on the receipt the matcher reads changes. */
export function instantHash(profile: ObjectiveProfile, receipt: MonitorReceipt): string {
  const view = {
    tags: [...profile.tags].sort(),
    terms: [...profile.terms].sort(),
    vendors: [...(profile.vendors ?? [])].sort(),
    vendor: receipt.vendor_name ?? "",
    category: receipt.category ?? "",
    receiptTags: receipt.tags ?? [],
    items: objectiveItemsForReceipt(receipt).map((item) => [item.key, item.purposeTags, item.categoryTags]),
  }
  return fnv1a(JSON.stringify(view))
}
