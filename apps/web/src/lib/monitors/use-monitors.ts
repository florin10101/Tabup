"use client"

/**
 * Client-side SWR hooks for monitors and alerts (Firebase auth).
 */

import useSWR, { mutate as globalMutate } from "swr"
import { useCallback, useEffect, useRef } from "react"
import { auth } from "@/lib/firebase"
import { emitLimitReached, isLimitReachedPayload } from "@/lib/billing/limit-events"
import { finishPendingSignal, finishSignalUpdate, startPendingSignal, startSignalUpdate } from "./pending-signals"
import type { AlertRow, MatchStatus, MonitorRow, SignalMatch } from "./types"

const SIGNAL_SWR_OPTIONS = {
  revalidateOnMount: true,
  revalidateOnFocus: false,
  revalidateOnReconnect: false,
  revalidateIfStale: false,
  dedupingInterval: 2000,
} as const

export interface MonitorLineItem {
  name?: string | null
  total?: number | null
  isDiscount?: boolean | null
  categoryTags?: string[] | null
  purposeTags?: string[] | null
  discounts?: { name?: string | null; amount?: number | null }[] | null
}

export interface MonitorReceipt {
  id: string
  vendor_name: string | null
  total_amount: number | null
  subtotal?: number | null
  tax_amount?: number | null
  tip_amount?: number | null
  tags: string[] | null
  receipt_date: string | null
  created_at: string
  receipt_type: string | null
  duplicate_status: string | null
  processing_status: string | null
  line_items: MonitorLineItem[] | null
  group_id?: string | null
  group_name?: string | null
  category?: string | null
  notes?: string | null
  matched_amount?: number
  matches?: SignalMatch[]
}

export function revalidateMonitors() {
  globalMutate("/api/monitors")
  globalMutate("/api/monitors/alerts")
  globalMutate(
    (key) => typeof key === "string" && key.startsWith("/api/monitors/") && key.includes("/receipts"),
  )
}

/**
 * Write a monitor's new config straight into every cached copy (the list and
 * each receipts view) so a page opened right after a save never reads the old
 * config while the background refetch is still in flight.
 */
export function setMonitorConfigInCache(monitorId: string, config: MonitorRow["config"]) {
  globalMutate(
    "/api/monitors",
    (current?: { monitors: MonitorRow[] }) =>
      current
        ? {
            ...current,
            monitors: current.monitors.map((monitor) =>
              monitor.id === monitorId ? { ...monitor, config } : monitor,
            ),
          }
        : current,
    { revalidate: false },
  )
  globalMutate(
    (key) => typeof key === "string" && key.startsWith(`/api/monitors/${monitorId}/receipts`),
    (current?: MonitorReceiptsResponse) =>
      current && current.monitor.id === monitorId
        ? { ...current, monitor: { ...current.monitor, config } }
        : current,
    { revalidate: false },
  )
}

async function authedFetch(url: string, options: RequestInit = {}) {
  const token = await auth.currentUser?.getIdToken()
  if (!token) throw new Error("Not authenticated")

  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "X-Receiptly-Client": "web",
      ...options.headers,
    },
  })

  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    if (response.status === 402 && isLimitReachedPayload(body)) {
      emitLimitReached(body)
      throw new Error(body.message)
    }
    throw new Error(body.error || "Request failed")
  }

  return response.json()
}

export function useMonitors(enabled: boolean) {
  const fetcher = useCallback((url: string) => authedFetch(url), [])
  const { data, error, isLoading, mutate } = useSWR<{ monitors: MonitorRow[] }>(
    enabled ? "/api/monitors" : null,
    fetcher,
    // The list is unmounted while a signal's detail page is open, so edits made
    // there cannot refetch it. Refetch on every mount (cached data still shows
    // instantly) so returning to the list never leaves a stale card.
    {
      ...SIGNAL_SWR_OPTIONS,
      // While the model is still reviewing receipts for a signal, keep checking so its total
      // replaces the "Reviewing" placeholder as soon as it is final.
      refreshInterval: (latest) =>
        latest?.monitors.some((monitor) => monitor.status_summary?.isReviewing) ? 3000 : 0,
    },
  )

  return {
    monitors: data?.monitors ?? [],
    isLoading,
    error,
    mutate,
  }
}

export interface MonitorReceiptsResponse {
  monitor: MonitorRow
  receipts: MonitorReceipt[]
  spent: number
  periodKey: string | null
  periodStart: string | null
  periodEnd?: string
  objective?: boolean
  pendingJudgment?: number
  untaggedReceipts?: number
  unclearItems?: number
  counts?: ObjectiveCounts
  totals?: ObjectiveCounts
}

export type ObjectiveReceipt = MonitorReceipt & { matches?: SignalMatch[] }
export interface ObjectiveCounts {
  pending: number
  confirmed: number
  dismissed: number
}

export type MonitorReceiptsRange = "all" | { from: string; to: string } | null

function receiptsUrl(monitorId: string, range: MonitorReceiptsRange): string {
  if (range === "all") return `/api/monitors/${monitorId}/receipts?range=all`
  if (range) return `/api/monitors/${monitorId}/receipts?from=${range.from}&to=${range.to}`
  return `/api/monitors/${monitorId}/receipts`
}

/** The monitor plus the receipts matching its scope for the current period (or `range`, if given). */
export function useMonitorReceipts(
  monitorId: string | null,
  range: MonitorReceiptsRange = null,
  prefetchRanges: MonitorReceiptsRange[] = [],
) {
  const fetcher = useCallback((url: string) => authedFetch(url), [])
  const prefetched = useRef<Set<string>>(new Set())
  const { data, error, isLoading, mutate } = useSWR<MonitorReceiptsResponse>(
    monitorId ? receiptsUrl(monitorId, range) : null,
    fetcher,
    // Switching `range` changes the key; keep showing the previous range's data
    // (with isLoading true) so the signal page can refresh in place.
    // Do not set revalidateOnMount: false — with an empty cache SWR skips the
    // first fetch, and waitingForThisMonitor then spins forever.
    { ...SIGNAL_SWR_OPTIONS, keepPreviousData: true },
  )

  // Previous data may belong to a different signal. Keep it out of the UI, and
  // keep reporting loading so the page does not flash "not found" while the
  // new signal's request is in flight (keepPreviousData leaves isLoading false).
  const current = data && data.monitor.id === monitorId ? data : undefined
  const waitingForThisMonitor = Boolean(monitorId) && !current && !error

  // Once the current range is on screen, quietly load the other presets into the
  // cache so switching ranges is instant instead of waiting on the network.
  const prefetchKey = monitorId ? prefetchRanges.map((r) => receiptsUrl(monitorId, r)).join("|") : ""
  const hasCurrent = Boolean(current)
  useEffect(() => {
    if (!monitorId || !hasCurrent || !prefetchKey) return
    for (const url of prefetchKey.split("|")) {
      if (prefetched.current.has(url)) continue
      prefetched.current.add(url)
      void globalMutate(url, fetcher(url), { revalidate: false }).catch(() => prefetched.current.delete(url))
    }
  }, [monitorId, hasCurrent, prefetchKey, fetcher])

  return {
    monitor: current?.monitor ?? null,
    receipts: current?.receipts ?? [],
    spent: current?.spent ?? 0,
    periodKey: current?.periodKey ?? null,
    periodStart: current?.periodStart ?? null,
    periodEnd: current?.periodEnd ?? null,
    isObjective: current?.objective === true,
    pendingJudgment: current?.pendingJudgment ?? 0,
    untaggedReceipts: current?.untaggedReceipts ?? 0,
    unclearItems: current?.unclearItems ?? 0,
    counts: current?.counts ?? { pending: 0, confirmed: 0, dismissed: 0 },
    totals: current?.totals ?? { pending: 0, confirmed: 0, dismissed: 0 },
    isLoading: isLoading || waitingForThisMonitor,
    error,
    mutate,
  }
}

export function useAlerts(enabled: boolean, opts: { pollMs?: number } = {}) {
  const fetcher = useCallback((url: string) => authedFetch(url), [])
  const { data, error, isLoading, mutate } = useSWR<{ alerts: AlertRow[]; unreadCount: number }>(
    enabled ? "/api/monitors/alerts" : null,
    fetcher,
    {
      revalidateOnFocus: true,
      dedupingInterval: 2000,
      refreshInterval: opts.pollMs ?? 30000,
    },
  )

  return {
    alerts: data?.alerts ?? [],
    unreadCount: data?.unreadCount ?? 0,
    isLoading,
    error,
    mutate,
  }
}

export async function createMonitorRequest(input: {
  name: string
  type: "budget" | "date"
  config: Record<string, unknown>
}) {
  const pendingId = startPendingSignal(input)
  try {
    const result = await authedFetch("/api/monitors", { method: "POST", body: JSON.stringify(input) })
    const saved = result?.monitor as MonitorRow | undefined
    if (saved) {
      await globalMutate(
        "/api/monitors",
        (current?: { monitors: MonitorRow[] }) =>
          current
            ? { ...current, monitors: [saved, ...current.monitors.filter((monitor) => monitor.id !== saved.id)] }
            : current,
        { revalidate: false },
      )
    }
    revalidateMonitors()
    return result
  } finally {
    finishPendingSignal(pendingId)
  }
}

/**
 * Saves the change, then writes the saved signal into the list cache right
 * away and refetches the rest, so the Signals tab never shows stale data no
 * matter which screen made the edit.
 */
export async function updateMonitorRequest(
  input: { id: string; status?: string; config?: Record<string, unknown>; name?: string },
  options?: { silent?: boolean },
) {
  const silent = options?.silent ?? false
  if (!silent) startSignalUpdate(input.id)
  try {
    const result = await authedFetch("/api/monitors", { method: "PATCH", body: JSON.stringify(input) })
    const saved = result?.monitor as MonitorRow | undefined
    if (saved) {
      await globalMutate(
        "/api/monitors",
        (current?: { monitors: MonitorRow[] }) =>
          current
            ? {
                ...current,
                monitors: current.monitors.map((monitor) =>
                  monitor.id === saved.id ? { ...monitor, ...saved } : monitor,
                ),
              }
            : current,
        { revalidate: false },
      )
    }
    revalidateMonitors()
    return result
  } finally {
    if (!silent) finishSignalUpdate(input.id)
  }
}

export async function deleteMonitorRequest(id: string) {
  const result = await authedFetch("/api/monitors", { method: "DELETE", body: JSON.stringify({ id }) })
  globalMutate(
    "/api/monitors",
    (current?: { monitors: MonitorRow[] }) =>
      current ? { ...current, monitors: current.monitors.filter((monitor) => monitor.id !== id) } : current,
    { revalidate: false },
  )
  globalMutate(
    (key) => typeof key === "string" && key.startsWith(`/api/monitors/${id}/receipts`),
    undefined,
    { revalidate: false },
  )
  globalMutate("/api/monitors")
  globalMutate("/api/monitors/alerts")
  return result
}

export interface JudgeProgress {
  judged: number
  remaining: number
  failed: number
}

export async function judgeMonitorRequest(
  id: string,
  window: { from: string | null; to: string | null } = { from: null, to: null },
): Promise<JudgeProgress> {
  return authedFetch(`/api/monitors/${id}/judge`, { method: "POST", body: JSON.stringify(window) })
}

export async function backfillTagsRequest(window: { from: string; to: string }) {
  return authedFetch("/api/receipts/backfill-tags", { method: "POST", body: JSON.stringify(window) }) as Promise<{
    tagged: number
    remaining: number
  }>
}

export async function reviewMatchesRequest(
  id: string,
  target: { ids: string[] } | { all: "likely" } | {
    receipts: { receipt_id: string; item_key: string; item_name: string; amount: number }[]
  },
  status: MatchStatus,
) {
  return authedFetch(`/api/monitors/${id}/matches`, {
    method: "PATCH",
    body: JSON.stringify({ ...target, status }),
  })
}

/** Adds expenses to a signal by hand; they count whether or not the signal's rule would have found them. */
export async function addReceiptsToMonitorRequest(id: string, receiptIds: string[]) {
  return authedFetch(`/api/monitors/${id}/matches`, { method: "POST", body: JSON.stringify({ receipt_ids: receiptIds }) })
}

/** Every expense the user has, for choosing ones to add to a signal. Only fetched while `enabled`. */
export function useReceiptPicker(enabled: boolean) {
  const fetcher = useCallback((url: string) => authedFetch(url), [])
  const { data, isLoading } = useSWR<{ receipts: MonitorReceipt[] }>(
    enabled ? "/api/receipts?sortBy=receipt_date&sortOrder=desc" : null,
    fetcher,
    { revalidateOnFocus: false },
  )
  return { receipts: data?.receipts ?? [], isLoading }
}

export async function markAlertReadRequest(id: string) {
  return authedFetch("/api/monitors/alerts", { method: "PATCH", body: JSON.stringify({ id }) })
}

export async function markAllAlertsReadRequest() {
  return authedFetch("/api/monitors/alerts", { method: "PATCH", body: JSON.stringify({ markAll: true }) })
}
