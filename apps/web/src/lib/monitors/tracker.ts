/**
 * Pure trend math for trackers: buckets a signal's matching receipts over
 * time and derives the headline stats. No I/O and no React, so the signal
 * page and any future surface (assistant cards, exports) share one source of
 * truth for the numbers.
 */

import type { MonitorReceipt } from "./use-monitors"
import { effectiveDate, matchedAmountForReceipt, matchedLineItemsForReceipt, objectiveMatchedItems } from "./engine"
import type { BudgetMonitorConfig, SignalMatch, TrackerMetric } from "./types"

export type TrendGranularity = "day" | "week" | "month"

export interface TrendPoint {
  key: string
  label: string
  /** Metric value for this bucket; null when the bucket has no data and a gap reads better than zero. */
  value: number | null
  /** Receipts that landed in this bucket. */
  count: number
  /** Sum of purchase amounts in this bucket, before returns. */
  purchased: number
  /** Magnitude of returns/refunds in this bucket (always >= 0). */
  returned: number
}

export interface TrendChange {
  from: TrendPoint
  to: TrendPoint
  delta: number
  /** Null when the starting value is zero. */
  pct: number | null
  /** "since-first" compares first vs last bucket; "vs-previous" compares the last two buckets with data. */
  kind: "since-first" | "vs-previous"
}

export interface TrendResult {
  granularity: TrendGranularity
  points: TrendPoint[]
  totalSpend: number
  purchases: number
  /** Mean price per matching item (or per receipt when no item-level data exists). */
  avgPrice: number | null
  /** Mean spend per bucket across the whole window. */
  avgPerBucket: number
  latest: TrendPoint | null
  change: TrendChange | null
}

/** A new tracker always charts spend, plus its own metric when that is something else. */
export function defaultTrackerCharts(metric?: TrackerMetric): TrackerMetric[] {
  return metric && metric !== "spend" ? ["spend", metric] : ["spend"]
}

/** The chart views a tracker shows: its saved list, or the default for older signals. */
export function trackerCharts(config: Pick<BudgetMonitorConfig, "charts" | "metric">): TrackerMetric[] {
  return config.charts && config.charts.length > 0 ? config.charts : defaultTrackerCharts(config.metric)
}

export const METRIC_LABELS: Record<TrackerMetric, string> = {
  spend: "Spend",
  avg_price: "Price",
  purchases: "Purchases",
}

/** 1M reads daily, 6M weekly, 1Y and longer monthly; custom and all-time ranges follow the same rule. */
export function pickGranularity(days: number): TrendGranularity {
  if (days <= 31) return "day"
  if (days <= 190) return "week"
  return "month"
}

export function granularityNoun(granularity: TrendGranularity): string {
  return granularity === "day" ? "day" : granularity === "week" ? "week" : "month"
}

function utcDate(value: string): Date {
  return new Date(`${value}T00:00:00Z`)
}

function isoOf(date: Date): string {
  return date.toISOString().split("T")[0]
}

function bucketStart(date: Date, granularity: TrendGranularity): Date {
  const start = new Date(date)
  if (granularity === "week") {
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7))
  } else if (granularity === "month") {
    start.setUTCDate(1)
  }
  return start
}

function nextBucket(date: Date, granularity: TrendGranularity): Date {
  const next = new Date(date)
  if (granularity === "day") next.setUTCDate(next.getUTCDate() + 1)
  else if (granularity === "week") next.setUTCDate(next.getUTCDate() + 7)
  else next.setUTCMonth(next.getUTCMonth() + 1)
  return next
}

function bucketLabel(date: Date, granularity: TrendGranularity, spansYears: boolean): string {
  if (granularity === "month") {
    const month = date.toLocaleDateString(undefined, { month: "short", timeZone: "UTC" })
    return spansYears ? `${month} '${String(date.getUTCFullYear()).slice(2)}` : month
  }
  return `${date.getUTCMonth() + 1}/${date.getUTCDate()}`
}

export interface TrendBucket {
  key: string
  /** Inclusive YYYY-MM-DD bounds of the bucket. */
  start: string
  end: string
  /** Human label such as "Week of Mar 4". */
  label: string
}

/** Resolves a point key back to the date span it covers, so a chart click can filter the expense list. */
export function bucketFor(key: string, granularity: TrendGranularity): TrendBucket {
  const startDate = utcDate(key)
  const endDate = nextBucket(startDate, granularity)
  endDate.setUTCDate(endDate.getUTCDate() - 1)
  const label =
    granularity === "month"
      ? startDate.toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" })
      : `${granularity === "week" ? "Week of " : ""}${startDate.toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" })}`
  return { key, start: key, end: isoOf(endDate), label }
}

interface Accumulator {
  point: TrendPoint
  spend: number
  itemSum: number
  itemCount: number
}

export function buildTrend({
  receipts,
  config,
  metric,
  start,
  end,
}: {
  receipts: MonitorReceipt[]
  config: BudgetMonitorConfig
  metric: TrackerMetric
  /** Inclusive YYYY-MM-DD bounds of the window being charted. */
  start: string
  end: string
}): TrendResult {
  const days = Math.max(1, Math.round((utcDate(end).getTime() - utcDate(start).getTime()) / 86400000))
  const granularity = pickGranularity(days)
  const spansYears = utcDate(start).getUTCFullYear() !== utcDate(end).getUTCFullYear()

  const buckets = new Map<string, Accumulator>()
  const order: string[] = []
  const ensure = (date: Date): Accumulator => {
    const bucketDate = bucketStart(date, granularity)
    const key = isoOf(bucketDate)
    let bucket = buckets.get(key)
    if (!bucket) {
      bucket = {
        point: { key, label: bucketLabel(bucketDate, granularity, spansYears), value: null, count: 0, purchased: 0, returned: 0 },
        spend: 0,
        itemSum: 0,
        itemCount: 0,
      }
      buckets.set(key, bucket)
      order.push(key)
    }
    return bucket
  }

  // Zero-fill the window so quiet stretches still show up on the axis.
  const endDate = utcDate(end)
  for (let cursor = bucketStart(utcDate(start), granularity); cursor <= endDate; cursor = nextBucket(cursor, granularity)) {
    ensure(cursor)
  }

  let totalSpend = 0
  let totalItemSum = 0
  let totalItemCount = 0
  let totalReceiptSum = 0

  for (const receipt of receipts) {
    const date = effectiveDate(receipt)
    if (!date) continue
    const amount = receipt.matched_amount ?? matchedAmountForReceipt(receipt, config)
    const matches = (receipt as { matches?: SignalMatch[] }).matches
    const items = matches ? objectiveMatchedItems(receipt, matches) : matchedLineItemsForReceipt(receipt, config)

    const bucket = ensure(utcDate(date))
    bucket.point.count += 1
    if (amount < 0) bucket.point.returned += -amount
    else bucket.point.purchased += amount
    bucket.spend += amount
    totalSpend += amount
    totalReceiptSum += amount
    for (const item of items) {
      bucket.itemSum += item.amount
      bucket.itemCount += 1
      totalItemSum += item.amount
      totalItemCount += 1
    }
  }

  order.sort()
  const points: TrendPoint[] = order.map((key) => {
    const bucket = buckets.get(key)!
    const { point } = bucket
    point.purchased = Number(point.purchased.toFixed(2))
    point.returned = Number(point.returned.toFixed(2))
    if (metric === "spend") {
      point.value = Number(bucket.spend.toFixed(2))
    } else if (metric === "purchases") {
      point.value = point.count
    } else if (bucket.itemCount > 0) {
      point.value = Number((bucket.itemSum / bucket.itemCount).toFixed(2))
    } else if (point.count > 0) {
      point.value = Number((bucket.spend / point.count).toFixed(2))
    } else {
      point.value = null
    }
    return point
  })

  const withData = points.filter((point) => point.count > 0 && point.value !== null)
  const latest = withData.length ? withData[withData.length - 1] : null

  let change: TrendChange | null = null
  if (withData.length >= 2) {
    const kind = metric === "avg_price" ? "since-first" : "vs-previous"
    const from = kind === "since-first" ? withData[0] : withData[withData.length - 2]
    const to = withData[withData.length - 1]
    const delta = Number((to.value! - from.value!).toFixed(2))
    change = { from, to, delta, pct: from.value ? (delta / Math.abs(from.value)) * 100 : null, kind }
  }

  const purchases = points.reduce((sum, point) => sum + point.count, 0)
  const avgPrice =
    totalItemCount > 0 ? totalItemSum / totalItemCount : purchases > 0 ? totalReceiptSum / purchases : null

  return {
    granularity,
    points,
    totalSpend: Number(totalSpend.toFixed(2)),
    purchases,
    avgPrice: avgPrice === null ? null : Number(avgPrice.toFixed(2)),
    avgPerBucket: points.length ? Number((totalSpend / points.length).toFixed(2)) : 0,
    latest,
    change,
  }
}
