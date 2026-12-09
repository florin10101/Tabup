import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useAssistantContext } from '@/lib/assistant/assistant-provider'
import { formatAmount, formatShortDay, type AssistantReceipt } from './receipt-utils'

const COLLAPSED_ROWS = 8

export function ReceiptResultTable({
  receipts,
  title,
  total,
}: {
  receipts: AssistantReceipt[]
  title?: string | null
  total?: number
}) {
  const [expanded, setExpanded] = useState(false)
  const { assistant } = useAssistantContext()

  if (receipts.length === 0) return null

  const visible = expanded ? receipts : receipts.slice(0, COLLAPSED_ROWS)
  const hidden = receipts.length - visible.length
  const sum = typeof total === 'number' ? total : receipts.reduce((acc, receipt) => acc + receipt.total, 0)

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex items-baseline justify-between gap-2 border-b border-border px-3 py-2">
        <span className="truncate text-xs font-medium text-muted-foreground">
          {title || `${receipts.length} receipt${receipts.length === 1 ? '' : 's'}`}
        </span>
        <span className="shrink-0 text-xs text-muted-foreground">
          {receipts.length} item{receipts.length === 1 ? '' : 's'}
        </span>
      </div>

      <ul className="divide-y divide-border">
        {visible.map((receipt) => (
          <li key={receipt.id}>
            <Link
              to={`/receipt/${receipt.id}`}
              onClick={() => assistant.changeOpen(false)}
              className="flex items-center gap-3 px-3 py-2 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <span className="w-14 shrink-0 text-xs tabular-nums text-muted-foreground">
                {formatShortDay(receipt.date)}
              </span>
              <span className="min-w-0 flex-1 truncate text-sm text-foreground">{receipt.vendor}</span>
              {receipt.tags.length > 0 && (
                <span className="hidden shrink-0 truncate text-xs text-muted-foreground sm:block sm:max-w-32">
                  {receipt.tags.slice(0, 2).join(', ')}
                </span>
              )}
              <span className="shrink-0 text-sm font-medium tabular-nums text-foreground">
                {formatAmount(receipt.total)}
              </span>
            </Link>
          </li>
        ))}
      </ul>

      {hidden > 0 && (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="flex w-full items-center gap-1 border-t border-border px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <ChevronRight className="size-3.5" />
          Show {hidden} more
        </button>
      )}

      {expanded && receipts.length > COLLAPSED_ROWS && (
        <button
          type="button"
          onClick={() => setExpanded(false)}
          className="flex w-full items-center gap-1 border-t border-border px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <ChevronDown className="size-3.5" />
          Show less
        </button>
      )}

      <div className="flex items-baseline justify-between gap-2 border-t border-border bg-muted/50 px-3 py-2">
        <span className="text-xs font-medium text-muted-foreground">Total</span>
        <span className="text-sm font-semibold tabular-nums text-foreground">{formatAmount(sum)}</span>
      </div>
    </div>
  )
}
