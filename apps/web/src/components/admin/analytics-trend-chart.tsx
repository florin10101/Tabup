import { useState, type ReactElement } from 'react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  XAxis,
  YAxis,
} from 'recharts'
import { CircleHelp, Maximize2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { AdminTrendChartType } from '@/lib/admin-preferences'
import { cn } from '@/lib/utils'

export interface TrendSeries {
  key: string
  label: string
  stackId?: string
  yAxisId?: 'left' | 'right'
}

interface AnalyticsTrendChartProps {
  title: string
  description?: string
  helpText?: string
  data: Array<Record<string, string | number>>
  series: TrendSeries[]
  config: ChartConfig
  chartType?: AdminTrendChartType
  yTickFormatter?: (value: number) => string
  rightYTickFormatter?: (value: number) => string
  valueFormatter?: (value: number, key: string) => string
  emptyMessage?: string
  className?: string
}

function ChartTitleWithHelp({ title, helpText }: { title: string; helpText?: string }) {
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <CardTitle className="text-base">{title}</CardTitle>
      {helpText && (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className="inline-flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={`About ${title}`}
            >
              <CircleHelp className="size-3.5" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" className="max-w-xs text-left leading-relaxed">
            {helpText}
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  )
}

function defaultTick(value: number) {
  return new Intl.NumberFormat().format(value)
}

function TrendChartCanvas({
  data,
  series,
  config,
  chartType,
  yTickFormatter,
  rightYTickFormatter,
  valueFormatter,
  className,
}: {
  data: Array<Record<string, string | number>>
  series: TrendSeries[]
  config: ChartConfig
  chartType: AdminTrendChartType
  yTickFormatter: (value: number) => string
  rightYTickFormatter: (value: number) => string
  valueFormatter?: (value: number, key: string) => string
  className?: string
}) {
  const usesRightAxis = series.some((item) => item.yAxisId === 'right')

  const tooltipFormatter = (value: number | string, name: string) => {
    const numeric = typeof value === 'number' ? value : Number(value)
    const label = config[name]?.label || name
    const formatted = valueFormatter
      ? valueFormatter(Number.isFinite(numeric) ? numeric : 0, name)
      : defaultTick(Number.isFinite(numeric) ? numeric : 0)
    return `${formatted} ${label}`
  }

  const axes = (
    <>
      <CartesianGrid vertical={false} />
      <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={16} />
      <YAxis
        yAxisId="left"
        tickLine={false}
        axisLine={false}
        width={48}
        tickFormatter={yTickFormatter}
      />
      {usesRightAxis && (
        <YAxis
          yAxisId="right"
          orientation="right"
          tickLine={false}
          axisLine={false}
          width={48}
          tickFormatter={rightYTickFormatter}
        />
      )}
      <ChartTooltip
        content={(
          <ChartTooltipContent
            formatter={(value, name) => tooltipFormatter(value as number | string, String(name))}
          />
        )}
      />
      <ChartLegend content={<ChartLegendContent />} />
    </>
  )

  let chart: ReactElement
  if (chartType === 'line') {
    chart = (
      <LineChart data={data} margin={{ left: 4, right: 8, top: 8 }}>
        {axes}
        {series.map((item) => (
          <Line
            key={item.key}
            type="monotone"
            dataKey={item.key}
            yAxisId={item.yAxisId || 'left'}
            stroke={`var(--color-${item.key})`}
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 3 }}
          />
        ))}
      </LineChart>
    )
  } else if (chartType === 'area') {
    chart = (
      <AreaChart data={data} margin={{ left: 4, right: 8, top: 8 }}>
        {axes}
        {series.map((item) => (
          <Area
            key={item.key}
            type="monotone"
            dataKey={item.key}
            yAxisId={item.yAxisId || 'left'}
            stroke={`var(--color-${item.key})`}
            fill={`var(--color-${item.key})`}
            fillOpacity={0.25}
            strokeWidth={2}
            stackId={item.stackId}
          />
        ))}
      </AreaChart>
    )
  } else {
    chart = (
      <BarChart data={data} margin={{ left: 4, right: 8, top: 8 }}>
        {axes}
        {series.map((item) => (
          <Bar
            key={item.key}
            dataKey={item.key}
            yAxisId={item.yAxisId || 'left'}
            fill={`var(--color-${item.key})`}
            radius={item.stackId ? 0 : 4}
            stackId={item.stackId}
          />
        ))}
      </BarChart>
    )
  }

  return (
    <ChartContainer config={config} className={cn('aspect-auto w-full', className)}>
      {chart}
    </ChartContainer>
  )
}

export function AnalyticsTrendChart({
  title,
  description,
  helpText,
  data,
  series,
  config,
  chartType = 'bar',
  yTickFormatter = defaultTick,
  rightYTickFormatter = defaultTick,
  valueFormatter,
  emptyMessage = 'No data in the last 30 days.',
  className,
}: AnalyticsTrendChartProps) {
  const [fullscreen, setFullscreen] = useState(false)
  const hasValues = data.some((row) => series.some((item) => Number(row[item.key] || 0) > 0))

  return (
    <>
      <Card className={cn('gap-0 py-4 shadow-none', className)}>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 pb-2">
          <div className="min-w-0 space-y-1">
            <ChartTitleWithHelp title={title} helpText={helpText} />
            {description && <CardDescription>{description}</CardDescription>}
          </div>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-8 shrink-0"
            title="View fullscreen"
            aria-label={`View ${title} fullscreen`}
            onClick={() => setFullscreen(true)}
            disabled={!hasValues}
          >
            <Maximize2 className="size-4" />
          </Button>
        </CardHeader>
        <CardContent>
          {hasValues ? (
            <TrendChartCanvas
              data={data}
              series={series}
              config={config}
              chartType={chartType}
              yTickFormatter={yTickFormatter}
              rightYTickFormatter={rightYTickFormatter}
              valueFormatter={valueFormatter}
              className="h-56"
            />
          ) : (
            <p className="flex h-44 items-center justify-center text-sm text-muted-foreground">{emptyMessage}</p>
          )}
        </CardContent>
      </Card>

      <Dialog open={fullscreen} onOpenChange={setFullscreen}>
        <DialogContent
          showCloseButton={false}
          className="flex max-h-[95vh] w-[min(96vw,72rem)] max-w-none flex-col gap-4 overflow-hidden sm:max-w-none"
        >
          <DialogHeader className="flex flex-row items-start justify-between gap-3 space-y-0 text-left">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1.5">
                <DialogTitle>{title}</DialogTitle>
                {helpText && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        className="inline-flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        aria-label={`About ${title}`}
                      >
                        <CircleHelp className="size-3.5" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" className="max-w-xs text-left leading-relaxed">
                      {helpText}
                    </TooltipContent>
                  </Tooltip>
                )}
              </div>
              {description && <DialogDescription>{description}</DialogDescription>}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-8 shrink-0"
              aria-label="Close fullscreen chart"
              onClick={() => setFullscreen(false)}
            >
              <X className="size-4" />
            </Button>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-auto pr-1">
            {hasValues ? (
              <TrendChartCanvas
                data={data}
                series={series}
                config={config}
                chartType={chartType}
                yTickFormatter={yTickFormatter}
                rightYTickFormatter={rightYTickFormatter}
                valueFormatter={valueFormatter}
                className="h-[min(75vh,40rem)]"
              />
            ) : (
              <p className="flex h-44 items-center justify-center text-sm text-muted-foreground">{emptyMessage}</p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
