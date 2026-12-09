/**
 * Objective matching helpers used by the signal detail UI.
 *
 * Judging itself runs on the API (`judgeMonitorRequest`). These functions
 * decide which stored rows still belong on a receipt after edits, and what a
 * judged signal has spent in a window.
 */

import {
  effectiveDate,
  judgeCandidates,
  judgeSpec,
  objectiveItemsForReceipt,
  type JudgeSpec,
  type ObjectiveItem,
} from "./engine"
import type { MonitorReceipt } from "./use-monitors"
import type { BudgetMonitorConfig, SignalMatch } from "./types"

/** Bump when the prompt changes enough that earlier judgments should be redone. */
const JUDGE_VERSION = 3
const MAX_NOTES_LENGTH = 600
const MAX_ITEM_NAME_LENGTH = 100

export const AI_HASH_PREFIX = "ai:"

function judgeView(receipt: MonitorReceipt, items: ObjectiveItem[]) {
  return {
    vendor: receipt.vendor_name ?? "",
    date: effectiveDate(receipt),
    category: receipt.category ?? "",
    tags: receipt.tags ?? [],
    group: receipt.group_name ?? "",
    notes: (receipt.notes ?? "").slice(0, MAX_NOTES_LENGTH),
    total: (receipt.total_amount ?? 0).toFixed(2),
    tax: (receipt.tax_amount ?? 0).toFixed(2),
    items: items.map((item) => ({
      name: item.name.slice(0, MAX_ITEM_NAME_LENGTH),
      amount: item.amount.toFixed(2),
      tags: item.categoryTags,
      purpose: item.purposeTags,
    })),
  }
}

/** Compact sync SHA-256 (browser-safe) so client helpers can mirror the server hash. */
function sha256Hex(message: string): string {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ])
  const bytes = new TextEncoder().encode(message)
  const bitLen = bytes.length * 8
  const withPad = new Uint8Array(((bytes.length + 9 + 63) & ~63))
  withPad.set(bytes)
  withPad[bytes.length] = 0x80
  const view = new DataView(withPad.buffer)
  view.setUint32(withPad.length - 4, bitLen >>> 0, false)
  view.setUint32(withPad.length - 8, Math.floor(bitLen / 0x100000000), false)

  let h0 = 0x6a09e667
  let h1 = 0xbb67ae85
  let h2 = 0x3c6ef372
  let h3 = 0xa54ff53a
  let h4 = 0x510e527f
  let h5 = 0x9b05688c
  let h6 = 0x1f83d9ab
  let h7 = 0x5be0cd19
  const w = new Uint32Array(64)
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n))

  for (let offset = 0; offset < withPad.length; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4, false)
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
    }
    let a = h0
    let b = h1
    let c = h2
    let d = h3
    let e = h4
    let f = h5
    let g = h6
    let h = h7
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
      const ch = (e & f) ^ (~e & g)
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const temp2 = (S0 + maj) >>> 0
      h = g
      g = f
      f = e
      e = (d + temp1) >>> 0
      d = c
      c = b
      b = a
      a = (temp1 + temp2) >>> 0
    }
    h0 = (h0 + a) >>> 0
    h1 = (h1 + b) >>> 0
    h2 = (h2 + c) >>> 0
    h3 = (h3 + d) >>> 0
    h4 = (h4 + e) >>> 0
    h5 = (h5 + f) >>> 0
    h6 = (h6 + g) >>> 0
    h7 = (h7 + h) >>> 0
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7].map((v) => v.toString(16).padStart(8, "0")).join("")
}

/** Hash for a receipt's rows; changes with the signal's wording or the receipt. */
export function judgeHash(spec: JudgeSpec, receipt: MonitorReceipt): string {
  return (
    AI_HASH_PREFIX +
    sha256Hex(JSON.stringify({ v: JUDGE_VERSION, spec, view: judgeView(receipt, objectiveItemsForReceipt(receipt)) })).slice(
      0,
      29,
    )
  )
}

/** Judgments that still point at an item on the receipt as it is now. */
export function liveMatches(receipts: MonitorReceipt[], matches: SignalMatch[]): SignalMatch[] {
  const liveAmounts = new Map<string, Map<string, number>>()
  for (const receipt of receipts) {
    liveAmounts.set(receipt.id, new Map(objectiveItemsForReceipt(receipt).map((item) => [item.key, item.amount])))
  }
  return matches
    .filter((match) => liveAmounts.get(match.receipt_id)?.has(match.item_key))
    .map((match) => {
      const amount = liveAmounts.get(match.receipt_id)?.get(match.item_key)
      return amount === undefined ? match : { ...match, amount: Number(amount.toFixed(2)) }
    })
}

/**
 * Matches to show: live, not "no", and either decided by the user or still
 * computed from the current signal and receipt. Pending matches from an older
 * version of the signal or receipt are hidden; decided ones always stay.
 */
export function visibleMatches(candidates: MonitorReceipt[], stored: SignalMatch[], spec: JudgeSpec): SignalMatch[] {
  const byId = new Map(candidates.map((receipt) => [receipt.id, receipt]))
  const hashes = new Map<string, string>()
  const currentHash = (receipt: MonitorReceipt) => {
    let hash = hashes.get(receipt.id)
    if (!hash) {
      hash = judgeHash(spec, receipt)
      hashes.set(receipt.id, hash)
    }
    return hash
  }

  const live = liveMatches(candidates, stored)
  const rejudged = new Set<string>()
  for (const match of live) {
    const receipt = byId.get(match.receipt_id)
    if (receipt && match.input_hash === currentHash(receipt)) rejudged.add(match.receipt_id)
  }

  return live.filter((match) => {
    if (match.verdict === "no") return false
    if (match.status !== "pending") return true
    const receipt = byId.get(match.receipt_id)
    if (!receipt) return false
    return match.input_hash === currentHash(receipt) || !rejudged.has(receipt.id)
  })
}

/** Candidates that still have an item without a judgment from the current signal and receipt, newest first. */
export function pendingReceipts(spec: JudgeSpec, candidates: MonitorReceipt[], stored: SignalMatch[]): MonitorReceipt[] {
  const hashByRow = new Map(stored.map((match) => [`${match.receipt_id}|${match.item_key}`, match.input_hash]))
  return candidates.filter((receipt) => {
    const hash = judgeHash(spec, receipt)
    return objectiveItemsForReceipt(receipt).some((item) => hashByRow.get(`${receipt.id}|${item.key}`) !== hash)
  })
}

/** What a judged signal has spent in a window: every visible item the user has not removed. */
export function judgedSpent(
  config: BudgetMonitorConfig,
  receipts: MonitorReceipt[],
  start: string,
  end: string,
  stored: SignalMatch[],
): number {
  const spec = judgeSpec(config)
  const candidates = judgeCandidates(config, receipts, start, end)
  const total = visibleMatches(candidates, stored, spec)
    .filter((match) => match.status !== "dismissed")
    .reduce((sum, match) => sum + match.amount, 0)
  return Number(total.toFixed(2))
}
