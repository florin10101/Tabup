import { cn } from '@/lib/utils'
import { normalizeTicketStatus, STATUS_LABELS, type TicketStatus } from '@/lib/support/schema'

const STYLES: Record<TicketStatus, string> = {
  new: 'bg-warning/15 text-warning',
  in_progress: 'bg-sky-100 text-sky-900 dark:bg-sky-500/20 dark:text-sky-200',
  closed: 'bg-muted text-muted-foreground',
}

export function TicketStatusBadge({ status }: { status: TicketStatus | string }) {
  const normalized = normalizeTicketStatus(status)
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-medium',
        STYLES[normalized],
      )}
    >
      {STATUS_LABELS[normalized]}
    </span>
  )
}

export function formatTicketDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}
