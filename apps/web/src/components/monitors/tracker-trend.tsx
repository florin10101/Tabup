"use client"

/**
 * Chart views for track-only signals. The signal page owns the date range and
 * total spend (a sticky control box); this component renders one bounded card
 * per chart view. A signal starts with the single view that matches its
 * spend chart (plus its own metric, if different), and people can add the other
 * views or remove them again; the list is saved on the signal.
 * Tapping a bar narrows the expense list to that day/week/month, and the
 * highlight is shared across every chart because they bucket identically.
 * All numbers come from lib/monitors/tracker.ts so this file stays presentational.
 */

import { useEffect, useMemo, useRef, useState } from "react"
import { Plus, X } from "lucide-react"
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Rectangle, XAxis, YAxis } from "recharts"
import { Button } from "@/components/ui/button"
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import type { MonitorReceipt } from "@/lib/monitors/use-monitors"
import {
  bucketFor,
  buildTrend,
  METRIC_LABELS,
  trackerCharts,
  type TrendBucket,
  type TrendResult,
} from "@/lib/monitors/tracker"
import type { BudgetMonitorConfig, TrackerMetric } from "@/lib/monitors/types"

const ALL_METRICS: TrackerMetric[] = ["spend", "avg_price", "purchases"]

const CHART_LABELS: Record<TrackerMetric, string> = {
  spend: "Spend",
  avg_price: "Avg price",
  purchases: "Purchases",
}

const CHART_COLORS: Record<TrackerMetric, string> = {
  spend: "var(--metric-spend)",
  avg_price: "var(--metric-avg-price)",
  purchases: "var(--metric-purchases)",
}

function money(value: number): string {
  return `${value < 0 ? "-" : ""}$${Math.abs(value).toFixed(2)}`
}

function formatValue(metric: TrackerMetric, value: number): string {
  return metric === "purchases" ? String(Math.round(value)) : money(value)
}

function headlineFor(
  metric: TrackerMetric,
  trend: TrendResult,
  selectedKey: string | null,
  rangeCopy: string,
): { value: string; caption: string } {
  const selected = selectedKey ? trend.points.find((point) => point.key === selectedKey) : undefined
  if (selected && selected.count > 0 && selected.value !== null) {
    return { value: formatValue(metric, selected.value), caption: selected.label }
  }
  const total =
    metric === "spend" ? trend.totalSpend : metric === "purchases" ? trend.purchases : trend.avgPrice
  return { value: total === null ? "--" : formatValue(metric, total), caption: shortRange(rangeCopy) }
}

/** "in the last month" -> "Past month", "across all time" -> "All time". */
function shortRange(copy: string): string {
  if (copy.startsWith("in the last ")) return `Past ${copy.slice("in the last ".length)}`
  if (copy.startsWith("in this ")) return `This ${copy.slice("in this ".length)}`
  if (copy.startsWith("across ")) {
    const rest = copy.slice("across ".length)
    return rest.charAt(0).toUpperCase() + rest.slice(1)
  }
  return copy
}

function ChartCard({
  metric,
  trend,
  rangeCopy,
  selectedKey,
  onSelectBucket,
  onRemove,
}: {
  metric: TrackerMetric
  trend: TrendResult
  rangeCopy: string
  selectedKey: string | null
  onSelectBucket: (bucket: TrendBucket | null) => void
  onRemove?: () => void
}) {
  const isPrice = metric === "avg_price"
  const hasData = trend.purchases > 0
  const headline = headlineFor(metric, trend, selectedKey, rangeCopy)
  const tickInterval = trend.points.length > 10 ? Math.ceil(trend.points.length / 7) - 1 : 0
  const chartConfig: ChartConfig = { value: { label: CHART_LABELS[metric], color: CHART_COLORS[metric] } }

  // Returns net against spend, so a bucket's bar shows the kept spend in solid
  // color with the returned amount stacked above it in a lighter tint. When a
  // bucket nets to zero or below (returns only, or returns exceed purchases)
  // there is no kept spend, so the bar is just the returned amount.
  const hasReturns = metric === "spend" && trend.points.some((point) => point.returned > 0)
  const stackedData = trend.points.map((point) => {
    const net = point.value ?? 0
    const kept = Math.max(net, 0)
    const returnedPart = net > 0 ? Math.max(point.purchased - net, 0) : point.returned
    return { ...point, kept, returnedPart: Number(returnedPart.toFixed(2)) }
  })

  const returnsTooltip = (
    <ChartTooltip
      cursor={false}
      content={({ active, payload }) => {
        const point = active ? (payload?.[0]?.payload as (typeof stackedData)[number] | undefined) : undefined
        if (!point) return null
        return (
          <div className="grid min-w-[8rem] gap-1.5 rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl">
            <div className="font-medium">{point.label}</div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-muted-foreground">Spend</span>
              <span className="font-mono font-medium tabular-nums">{money(point.value ?? 0)}</span>
            </div>
            {point.returned > 0 ? (
              <div className="flex items-center justify-between gap-4">
                <span className="text-muted-foreground">Returned</span>
                <span className="font-mono font-medium tabular-nums">-{money(point.returned)}</span>
              </div>
            ) : null}
          </div>
        )
      }}
    />
  )

  function handleChartClick(state: { activeTooltipIndex?: number } | null) {
    const index = state?.activeTooltipIndex
    const point = typeof index === "number" ? trend.points[index] : undefined
    if (!point || point.count === 0) return
    onSelectBucket(point.key === selectedKey ? null : bucketFor(point.key, trend.granularity))
  }

  const tooltip = (
    <ChartTooltip
      content={
        <ChartTooltipContent
          formatter={(value) => (
            <div className="flex w-full items-center justify-between gap-2">
              <span className="text-muted-foreground">{METRIC_LABELS[metric]}</span>
              <span className="font-mono font-medium tabular-nums">{formatValue(metric, Number(value))}</span>
            </div>
          )}
        />
      }
    />
  )
  const xAxis = (
    <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={6} interval={tickInterval} tick={{ fontSize: 11 }} />
  )
  const yAxis = (
    <YAxis
      tickLine={false}
      axisLine={false}
      tickMargin={4}
      width={36}
      tick={{ fontSize: 11 }}
      allowDecimals={metric !== "purchases"}
      tickFormatter={(value: number) => (metric === "purchases" ? String(value) : `$${value}`)}
    />
  )

  return (
    <section
      data-chart={metric}
      className="flex scroll-mb-24 flex-col gap-2 rounded-xl border border-border bg-card p-4"
      aria-label={`${CHART_LABELS[metric]} chart`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-baseline gap-1.5 text-sm">
          <h3 className="shrink-0 font-medium text-foreground">{CHART_LABELS[metric]}</h3>
          {hasData ? (
            <>
              <span aria-hidden className="text-muted-foreground/50">
                {"\u00b7"}
              </span>
              <span className={`truncate ${selectedKey ? "text-foreground" : "text-muted-foreground"}`}>
                {headline.caption}
              </span>
            </>
          ) : null}
        </div>
        {onRemove ? (
          <div className="-my-2 -mr-2 flex shrink-0 items-center">
            <Button variant="ghost" size="icon" onClick={onRemove} aria-label={`Remove ${CHART_LABELS[metric]} chart`}>
              <X className="size-4" />
            </Button>
          </div>
        ) : null}
      </div>

      {hasData ? (
        <p className="text-3xl font-semibold leading-none tracking-tight tabular-nums text-foreground">
          {headline.value}
        </p>
      ) : null}

      {hasData && hasReturns ? (
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="size-2.5 rounded-sm" style={{ backgroundColor: CHART_COLORS[metric] }} />
            Spend
          </span>
          <span className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="size-2.5 rounded-sm"
              style={{ backgroundColor: CHART_COLORS[metric], opacity: 0.3 }}
            />
            Returned
          </span>
        </div>
      ) : null}

      {!hasData ? (
        <div className="flex h-40 items-center justify-center rounded-lg border border-dashed px-4 text-center text-sm text-muted-foreground">
          No data in this range
        </div>
      ) : (
        <ChartContainer config={chartConfig} className="h-40 w-full cursor-pointer sm:h-48">
          {isPrice ? (
            <LineChart data={trend.points} margin={{ left: 0, right: 8, top: 8 }} onClick={handleChartClick}>
              <CartesianGrid vertical={false} strokeDasharray="3 3" />
              {xAxis}
              {yAxis}
              {tooltip}
              <Line
                isAnimationActive={false}
                dataKey="value"
                type="monotone"
                stroke="var(--color-value)"
                strokeWidth={2}
                dot={(props: {
                  cx?: number
                  cy?: number
                  payload?: { key: string; value: number | null; count: number }
                  index?: number
                }) => {
                  const { cx, cy, payload, index } = props
                  const hasPoint = payload && payload.count > 0 && payload.value !== null
                  if (!hasPoint || cx === undefined || cy === undefined || !Number.isFinite(cx) || !Number.isFinite(cy)) {
                    return <g key={payload?.key ?? index} />
                  }
                  const isSelected = payload?.key === selectedKey
                  return (
                    <circle
                      key={payload?.key ?? index}
                      cx={cx}
                      cy={cy}
                      r={isSelected ? 5 : 3}
                      fill="var(--color-value)"
                      stroke={isSelected ? "var(--background)" : "none"}
                      strokeWidth={2}
                    />
                  )
                }}
                connectNulls
              />
            </LineChart>
          ) : hasReturns ? (
            <BarChart
              data={stackedData}
              margin={{ left: 0, right: 4, top: 4 }}
              barCategoryGap="6%"
              onClick={handleChartClick}
            >
              <CartesianGrid vertical={false} strokeDasharray="3 3" />
              {xAxis}
              {yAxis}
              {returnsTooltip}
              <Bar
                isAnimationActive={false}
                dataKey="kept"
                stackId="spend"
                fill="var(--color-value)"
                maxBarSize={28}
                shape={(props: {
                  x?: number
                  y?: number
                  width?: number
                  height?: number
                  fill?: string
                  fillOpacity?: number
                  payload?: { returnedPart: number }
                }) => (
                  <Rectangle
                    x={props.x}
                    y={props.y}
                    width={props.width}
                    height={props.height}
                    fill={props.fill}
                    fillOpacity={props.fillOpacity}
                    radius={props.payload && props.payload.returnedPart > 0 ? 0 : [3, 3, 0, 0]}
                  />
                )}
              >
                {stackedData.map((point) => (
                  <Cell
                    key={point.key}
                    fill="var(--color-value)"
                    fillOpacity={selectedKey && point.key !== selectedKey ? 0.3 : 1}
                  />
                ))}
              </Bar>
              <Bar isAnimationActive={false} dataKey="returnedPart" stackId="spend" fill="var(--color-value)" maxBarSize={28} radius={[3, 3, 0, 0]}>
                {stackedData.map((point) => (
                  <Cell
                    key={point.key}
                    fill="var(--color-value)"
                    fillOpacity={selectedKey && point.key !== selectedKey ? 0.1 : 0.3}
                  />
                ))}
              </Bar>
            </BarChart>
          ) : (
            <BarChart
              data={trend.points}
              margin={{ left: 0, right: 4, top: 4 }}
              barCategoryGap="6%"
              onClick={handleChartClick}
            >
              <CartesianGrid vertical={false} strokeDasharray="3 3" />
              {xAxis}
              {yAxis}
              {tooltip}
              <Bar isAnimationActive={false} dataKey="value" fill="var(--color-value)" maxBarSize={28} radius={[3, 3, 0, 0]}>
                {trend.points.map((point) => (
                  <Cell
                    key={point.key}
                    fill="var(--color-value)"
                    fillOpacity={selectedKey && point.key !== selectedKey ? 0.3 : 1}
                  />
                ))}
              </Bar>
            </BarChart>
          )}
        </ChartContainer>
      )}
    </section>
  )
}

export function TrackerCharts({
  receipts,
  config,
  rangeStart,
  rangeEnd,
  rangeCopy,
  selectedKey,
  onSelectBucket,
  onChartsChange,
}: {
  receipts: MonitorReceipt[]
  config: BudgetMonitorConfig
  rangeStart: string
  rangeEnd: string
  /** Short phrase for the selected window, e.g. "in the last month". */
  rangeCopy: string
  /** Key of the bucket currently narrowing the expense list, if any. */
  selectedKey: string | null
  onSelectBucket: (bucket: TrendBucket | null) => void
  /** Saves the chart list on the signal. Rejecting reverts the change on screen. */
  onChartsChange?: (charts: TrackerMetric[]) => Promise<void>
}) {
  const [views, setViews] = useState<TrackerMetric[]>(() => trackerCharts(config))
  const savedCharts = trackerCharts(config).join(",")

  // Picks up chart lists saved from the editor. Skip when the list already matches,
  // so an add/remove that has not round-tripped yet is left alone.
  useEffect(() => {
    setViews((current) => (current.join(",") === savedCharts ? current : trackerCharts(config)))
    // savedCharts is the serialized list; config is read from the render that produced it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedCharts])

  const containerRef = useRef<HTMLDivElement>(null)
  const pendingScrollRef = useRef<TrackerMetric | null>(null)

  function updateViews(next: TrackerMetric[]) {
    const previous = views
    setViews(next)
    onChartsChange?.(next).catch(() => setViews(previous))
  }

  function addView(metric: TrackerMetric) {
    pendingScrollRef.current = metric
    updateViews([...views, metric])
  }

  // Bring a newly added chart fully into view. The delay lets the menu finish
  // closing and restoring focus, which would otherwise interrupt the scroll.
  useEffect(() => {
    const metric = pendingScrollRef.current
    if (!metric) return
    pendingScrollRef.current = null
    const timeout = window.setTimeout(() => {
      containerRef.current
        ?.querySelector<HTMLElement>(`[data-chart="${metric}"]`)
        ?.scrollIntoView({ behavior: "smooth", block: "nearest" })
    }, 50)
    return () => window.clearTimeout(timeout)
  }, [views])

  const trends = useMemo(() => {
    const build = (m: TrackerMetric) => buildTrend({ receipts, config, metric: m, start: rangeStart, end: rangeEnd })
    return { spend: build("spend"), avg_price: build("avg_price"), purchases: build("purchases") }
  }, [receipts, config, rangeStart, rangeEnd])

  const available = ALL_METRICS.filter((metric) => !views.includes(metric))

  return (
    <div ref={containerRef} className="flex flex-col gap-4">
      {views.map((metric) => (
        <ChartCard
          key={metric}
          metric={metric}
          trend={trends[metric]}
          rangeCopy={rangeCopy}
          selectedKey={selectedKey}
          onSelectBucket={onSelectBucket}
          onRemove={views.length > 1 ? () => updateViews(views.filter((item) => item !== metric)) : undefined}
        />
      ))}

      {available.length > 0 ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-dashed border-border text-sm font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
            >
              <Plus className="size-4" />
              Add chart
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="center">
            {available.map((metric) => (
              <DropdownMenuItem key={metric} onSelect={() => addView(metric)}>
                {CHART_LABELS[metric]}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  )
}
