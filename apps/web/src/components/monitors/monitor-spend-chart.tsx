/**
 * Pure presentational bar chart: buckets a monitor's matching receipts into
 * day (weekly period) or week (monthly/annual period) buckets and renders
 * spend-over-time, with an optional reference line at the budget amount.
 * Bucketing logic lives here so it's isolated from the detail page.
 */

import { Bar, BarChart, CartesianGrid, ReferenceLine, XAxis, YAxis } from "recharts"
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"
import type { MonitorReceipt } from "@/lib/monitors/use-monitors"
import type { BudgetPeriod } from "@/lib/monitors/types"

interface Bucket {
  key: string
  label: string
  amount: number
}

function isoDay(value: string | null | undefined): string | null {
  if (!value) return null
  return value.split("T")[0]
}

function effectiveDate(receipt: MonitorReceipt): string | null {
  return isoDay(receipt.receipt_date) ?? isoDay(receipt.created_at)
}

/** Numeric M/D label, e.g. "1/6". */
function numericLabel(date: Date): string {
  return `${date.getUTCMonth() + 1}/${date.getUTCDate()}`
}

/** Monday-start week key + short numeric label for a given date. */
function weekBucket(date: Date): { key: string; label: string } {
  const monday = new Date(date)
  const dayNum = (monday.getDay() + 6) % 7
  monday.setDate(monday.getDate() - dayNum)
  const key = monday.toISOString().split("T")[0]
  return { key, label: numericLabel(monday) }
}

function dayBucket(date: Date): { key: string; label: string } {
  const key = date.toISOString().split("T")[0]
  return { key, label: numericLabel(date) }
}

/** Builds ordered, zero-filled buckets spanning the period so empty days/weeks still show up. */
function buildBuckets(period: BudgetPeriod, periodStart: string, now: Date, receipts: MonitorReceipt[]): Bucket[] {
  const bucketOf = period === "weekly" ? dayBucket : weekBucket
  const start = new Date(periodStart + "T00:00:00Z")
  const end = new Date(isoDay(now.toISOString())! + "T00:00:00Z")

  const order: string[] = []
  const labels = new Map<string, string>()
  const totals = new Map<string, number>()

  const step = period === "weekly" ? 1 : 7
  const cursor = new Date(start)
  while (cursor.getTime() <= end.getTime()) {
    const { key, label } = bucketOf(cursor)
    if (!totals.has(key)) {
      order.push(key)
      labels.set(key, label)
      totals.set(key, 0)
    }
    cursor.setUTCDate(cursor.getUTCDate() + step)
  }
  // Always include the bucket containing `end` even if the step overshot it.
  const { key: endKey, label: endLabel } = bucketOf(end)
  if (!totals.has(endKey)) {
    order.push(endKey)
    labels.set(endKey, endLabel)
    totals.set(endKey, 0)
  }

  for (const receipt of receipts) {
    const dateStr = effectiveDate(receipt)
    if (!dateStr) continue
    const date = new Date(dateStr + "T00:00:00Z")
    const { key } = bucketOf(date)
    if (!totals.has(key)) {
      order.push(key)
      labels.set(key, bucketOf(date).label)
      totals.set(key, 0)
    }
    // Chart uses absolute dollars so refunds still draw above the axis
    // (net spend stays signed in the summary total / receipt list).
    const contribution = Math.abs(receipt.matched_amount ?? receipt.total_amount ?? 0)
    totals.set(key, (totals.get(key) ?? 0) + contribution)
  }

  order.sort()
  return order.map((key) => ({ key, label: labels.get(key)!, amount: Number((totals.get(key) ?? 0).toFixed(2)) }))
}

const chartConfig: ChartConfig = {
  amount: { label: "Spent", color: "var(--chart-1)" },
}

export function MonitorSpendChart({
  receipts,
  period,
  periodStart,
  budgetAmount,
  now = new Date(),
}: {
  receipts: MonitorReceipt[]
  period: BudgetPeriod
  periodStart: string
  /** Undefined/0 hides the reference line (track-only monitors). */
  budgetAmount?: number
  now?: Date
}) {
  const buckets = buildBuckets(period, periodStart, now, receipts)
  const hasThreshold = Boolean(budgetAmount && budgetAmount > 0)

  if (buckets.every((b) => b.amount === 0)) {
    return (
      <div className="flex h-48 items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground">
        No matching spend yet this period
      </div>
    )
  }

  // On narrow screens, thin out the x-axis ticks so labels don't overlap.
  const tickInterval = buckets.length > 10 ? Math.ceil(buckets.length / 7) - 1 : 0

  return (
    <ChartContainer config={chartConfig} className="h-44 w-full sm:h-56">
      <BarChart data={buckets} margin={{ left: 0, right: 4, top: hasThreshold ? 16 : 4 }} barCategoryGap="6%">
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          tickMargin={6}
          interval={tickInterval}
          tick={{ fontSize: 11 }}
        />
        <YAxis
          domain={[0, "auto"]}
          allowDataOverflow={false}
          tickLine={false}
          axisLine={false}
          tickMargin={4}
          width={36}
          tick={{ fontSize: 11 }}
          tickFormatter={(value: number) => `$${value}`}
        />
        <ChartTooltip
          content={
            <ChartTooltipContent
              formatter={(value) => (
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-muted-foreground">Spent</span>
                  <span className="font-mono font-medium tabular-nums">${Number(value).toFixed(2)}</span>
                </div>
              )}
            />
          }
        />
        {hasThreshold ? (
          <ReferenceLine
            y={budgetAmount}
            stroke="var(--destructive)"
            strokeDasharray="4 4"
            label={{ value: `Budget $${budgetAmount}`, position: "insideTopRight", fill: "var(--destructive)", fontSize: 10 }}
          />
        ) : null}
        <Bar dataKey="amount" fill="var(--color-amount)" barSize={18} maxBarSize={18} radius={[3, 3, 0, 0]} />
      </BarChart>
    </ChartContainer>
  )
}
