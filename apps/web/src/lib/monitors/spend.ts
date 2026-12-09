/**
 * Reviewed spend
 *
 * One total for every budget signal, whichever way it finds expenses. A signal
 * with a "Track" description (or scoping chips) counts what the model judged to
 * belong; a keyword-only signal counts its keyword matches. Anything the user
 * removed is left out. The home card, the detail page and spend alerts all read
 * this number.
 */

import { isJudgedSignal, judgeCandidates, judgeSpec, keywordReviewedSpent, periodBoundsFor } from "./engine"
import { judgedSpent, pendingReceipts } from "./judge"
import type { MonitorReceipt } from "./use-monitors"
import type { BudgetMonitorConfig, MonitorType, SignalMatch } from "./types"

export interface ReviewState {
  /** The signal's total for its current period. */
  spent: number
  /** Receipts the model has not decided on yet; the total is not final while this is above 0. */
  pending: number
}

/** The signal's total and how many receipts still wait for the model, or null for non-budget signals. */
export function reviewStateFor(
  monitor: { id: string; type: MonitorType; config: unknown },
  receipts: MonitorReceipt[],
  stored: SignalMatch[] = [],
): ReviewState | null {
  if (monitor.type !== "budget") return null
  const config = monitor.config as BudgetMonitorConfig
  const { start, end } = periodBoundsFor(config)

  if (!isJudgedSignal(config)) {
    return { spent: keywordReviewedSpent(config, receipts, start, end, stored), pending: 0 }
  }
  const pending = pendingReceipts(judgeSpec(config), judgeCandidates(config, receipts, start, end), stored).length
  return { spent: judgedSpent(config, receipts, start, end, stored), pending }
}

/** The signal's total for its current period, or null for non-budget signals. */
export function reviewedSpentFor(
  monitor: { id: string; type: MonitorType; config: unknown },
  receipts: MonitorReceipt[],
  stored: SignalMatch[] = [],
): number | null {
  return reviewStateFor(monitor, receipts, stored)?.spent ?? null
}
