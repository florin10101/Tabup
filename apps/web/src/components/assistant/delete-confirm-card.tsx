import { useState } from 'react'
import { toast } from 'sonner'
import { CheckCircle2, Trash2, TriangleAlert, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { confirmDeleteReceiptRequest } from '@/lib/assistant/receipt-actions'
import { commitDeletedReceipt, notifyReceiptChanged, removeReceiptFromLists, restoreReceiptInLists } from '@/lib/assistant/receipt-sync'
import { deleteMonitorRequest, revalidateMonitors } from '@/lib/monitors/use-monitors'
import { MonitorCard } from '@/components/assistant/monitor-card'
import { formatAmount, formatCardDay, type AssistantReceipt } from './receipt-utils'
import type { MonitorRow } from '@/lib/monitors/types'

type Phase = 'confirming' | 'deleting' | 'deleted' | 'cancelled'

export function DeleteConfirmCard({
  receipt,
  monitor,
  onDeleted,
  resolution,
  onResolve,
}: {
  receipt?: AssistantReceipt
  monitor?: MonitorRow
  onDeleted?: () => void
  resolution?: Record<string, unknown>
  onResolve?: (resolution: Record<string, unknown>) => void
}) {
  const initialStatus = resolution?.status
  const [phase, setPhase] = useState<Phase>(
    initialStatus === 'deleted' || initialStatus === 'cancelled' ? initialStatus : 'confirming',
  )
  const isSignal = Boolean(monitor)

  async function handleConfirm() {
    if (receipt && !monitor) {
      setPhase('deleted')
      removeReceiptFromLists(receipt.id)
      try {
        await confirmDeleteReceiptRequest(receipt.id)
        const settled = commitDeletedReceipt(receipt.id)
        notifyReceiptChanged(receipt.id, 'deleted')
        await settled
        onResolve?.({ status: 'deleted' })
        onDeleted?.()
      } catch (error) {
        setPhase('confirming')
        restoreReceiptInLists({ id: receipt.id })
        toast.error(error instanceof Error ? error.message : 'Failed to delete')
      }
      return
    }

    setPhase('deleting')
    try {
      if (monitor) {
        await deleteMonitorRequest(monitor.id)
        revalidateMonitors()
      } else {
        throw new Error('Nothing to delete')
      }
      setPhase('deleted')
      onResolve?.({ status: 'deleted' })
      onDeleted?.()
    } catch (error) {
      setPhase('confirming')
      toast.error(error instanceof Error ? error.message : 'Failed to delete')
    }
  }

  if (phase === 'cancelled') {
    return (
      <div className="flex items-center gap-1.5 rounded-full border border-border bg-muted px-2.5 py-1 text-xs text-muted-foreground">
        <X className="size-3" />
        <span>Deletion cancelled</span>
      </div>
    )
  }

  if (phase === 'deleted') {
    return (
      <div className="flex items-center gap-1.5 rounded-full border border-border bg-muted px-2.5 py-1 text-xs text-muted-foreground">
        <CheckCircle2 className="size-3.5 text-primary" />
        <span>{isSignal ? 'Signal deleted' : 'Moved to Recently Deleted'}</span>
      </div>
    )
  }

  const deleting = phase === 'deleting'

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-destructive/30 bg-card p-4">
      <div className="flex items-center gap-1.5 text-xs font-medium text-destructive">
        <TriangleAlert className="size-3.5" />
        <span>{isSignal ? 'Delete this signal?' : 'Delete this receipt?'}</span>
      </div>

      {monitor ? (
        <MonitorCard monitor={monitor} />
      ) : receipt ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 px-3 py-2">
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-sm font-medium text-foreground">{receipt.vendor}</span>
            <span className="text-xs text-muted-foreground">{formatCardDay(receipt.date)}</span>
          </div>
          <span className="shrink-0 text-sm font-medium tabular-nums text-foreground">
            {formatAmount(receipt.total)}
          </span>
        </div>
      ) : null}

      <p className="text-xs text-muted-foreground">
        {isSignal
          ? "This can't be undone."
          : 'Moved to Recently Deleted and permanently deleted after 15 days.'}
      </p>

      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setPhase('cancelled')
            onResolve?.({ status: 'cancelled' })
          }}
          disabled={deleting}
          className="flex-none"
        >
          Cancel
        </Button>
        <Button variant="destructive" size="sm" onClick={handleConfirm} disabled={deleting} className="flex-1">
          {deleting ? (
            <Spinner className="size-4" />
          ) : (
            <>
              <Trash2 className="size-3.5" />
              Delete
            </>
          )}
        </Button>
      </div>
    </div>
  )
}
