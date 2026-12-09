import {
  formatUsageCount,
  isQualitativeKind,
  tierLabel,
  USAGE_LABELS,
  type PlanId,
  type UsageKind,
  type UsageMeter,
} from '@/lib/billing/plans'
import { cn } from '@/lib/utils'

const ASSISTANT_TOKEN_KINDS = new Set<UsageKind>(['assistant_input_token', 'assistant_output_token'])

type DisplayMeter =
  | { key: string; kind: UsageKind; used: number; limit: number; label: string }
  | { key: string; qualitative: true; atLimit: boolean; label: string }

/** Collapse raw assistant token meters into one qualitative "AI Assistant queries" row, like the POC. */
function buildDisplayMeters(usage: UsageMeter[]): DisplayMeter[] {
  const tokenMeters = usage.filter((meter) => ASSISTANT_TOKEN_KINDS.has(meter.kind))
  const rest = usage.filter((meter) => !ASSISTANT_TOKEN_KINDS.has(meter.kind))

  const assistantRow: DisplayMeter | null =
    tokenMeters.length > 0
      ? {
          key: 'assistant_query',
          qualitative: true,
          atLimit: tokenMeters.some((meter) => meter.used >= meter.limit),
          label: 'AI Assistant queries',
        }
      : null

  const meters: DisplayMeter[] = []
  let insertedAssistant = false

  for (const meter of rest) {
    // Match POC order: Assistant queries sits between Signal creations and AI deep searches.
    if (assistantRow && !insertedAssistant && meter.kind === 'semantic_search') {
      meters.push(assistantRow)
      insertedAssistant = true
    }
    meters.push({
      key: meter.kind,
      kind: meter.kind,
      used: meter.used,
      limit: meter.limit,
      label: USAGE_LABELS[meter.kind].short,
    })
  }

  if (assistantRow && !insertedAssistant) {
    meters.push(assistantRow)
  }

  return meters
}

export function UsageMeters({ usage, planId }: { usage: UsageMeter[]; planId: PlanId }) {
  const visible = buildDisplayMeters(usage)

  return (
    <ul className="grid gap-4">
      {visible.map((meter) => {
        if ('qualitative' in meter) {
          return (
            <li key={meter.key} className="flex items-baseline justify-between gap-3 text-sm">
              <span className="text-foreground">{meter.label}</span>
              <span className={cn(meter.atLimit ? 'font-medium text-destructive' : 'text-muted-foreground')}>
                {meter.atLimit ? 'Limit reached' : tierLabel(planId)}
              </span>
            </li>
          )
        }

        const atLimit = meter.used >= meter.limit

        if (isQualitativeKind(meter.kind)) {
          return (
            <li key={meter.key} className="flex items-baseline justify-between gap-3 text-sm">
              <span className="text-foreground">{meter.label}</span>
              <span className={cn(atLimit ? 'font-medium text-destructive' : 'text-muted-foreground')}>
                {atLimit ? 'Limit reached' : tierLabel(planId)}
              </span>
            </li>
          )
        }

        const ratio = meter.limit > 0 ? Math.min(meter.used / meter.limit, 1) : 1
        return (
          <li key={meter.key} className="grid gap-1.5">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="text-foreground">{meter.label}</span>
              <span className={cn('tabular-nums', atLimit ? 'font-medium text-destructive' : 'text-muted-foreground')}>
                {formatUsageCount(meter.used)} of {formatUsageCount(meter.limit)}
              </span>
            </div>
            <div
              role="progressbar"
              aria-label={meter.label}
              aria-valuemin={0}
              aria-valuemax={meter.limit}
              aria-valuenow={Math.min(meter.used, meter.limit)}
              className="h-1.5 overflow-hidden rounded-full bg-muted"
            >
              <div
                className={cn('h-full rounded-full transition-[width]', atLimit ? 'bg-destructive' : 'bg-foreground')}
                style={{ width: `${ratio * 100}%` }}
              />
            </div>
          </li>
        )
      })}
    </ul>
  )
}
