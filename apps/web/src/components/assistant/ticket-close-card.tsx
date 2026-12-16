'use client'

/**
 * Confirmation card when the assistant proposes closing a ticket.
 */

import { useState } from 'react'
import { toast } from 'sonner'
import { CheckCircle2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { STATUS_LABELS, closeTicket, type TicketStatus } from '@/lib/support/use-tickets'

type Phase = 'confirming' | 'closing' | 'closed' | 'cancelled'

export function TicketCloseCard({
  ticket,
  resolution,
  onResolve,
}: {
  ticket: { id: string; number: number; subject: string; status: TicketStatus }
  resolution?: Record<string, unknown>
  onResolve?: (resolution: Record<string, unknown>) => void
}) {
  const initialStatus = resolution?.status
  const [phase, setPhase] = useState<Phase>(
    initialStatus === 'closed' || initialStatus === 'cancelled' ? initialStatus : 'confirming',
  )

  async function handleConfirm() {
    setPhase('closing')
    try {
      await closeTicket(ticket.id)
      setPhase('closed')
      onResolve?.({ status: 'closed' })
    } catch (error) {
      setPhase('confirming')
      toast.error(
        error instanceof Error ? error.message : "We couldn't close this ticket. Please try again.",
      )
    }
  }

  if (phase === 'cancelled') {
    return (
      <div className="flex w-fit items-center gap-1.5 rounded-full border border-border bg-muted px-2.5 py-1 text-xs text-muted-foreground">
        <X className="size-3" />
        <span>Ticket kept open</span>
      </div>
    )
  }

  if (phase === 'closed') {
    return (
      <div className="flex w-fit items-center gap-1.5 rounded-full border border-border bg-muted px-2.5 py-1 text-xs text-muted-foreground">
        <CheckCircle2 className="size-3.5 text-primary" />
        <span>Ticket #{ticket.number} closed</span>
      </div>
    )
  }

  const closing = phase === 'closing'

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <CheckCircle2 className="size-3.5" aria-hidden="true" />
        <span>Close this ticket?</span>
      </div>

      <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 px-3 py-2">
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-medium text-foreground">{ticket.subject}</span>
          <span className="text-xs text-muted-foreground">Ticket #{ticket.number}</span>
        </div>
        <span className="shrink-0 text-xs text-muted-foreground">
          {STATUS_LABELS[ticket.status] ?? ticket.status}
        </span>
      </div>

      <p className="text-xs text-muted-foreground text-pretty">
        Closing marks the ticket as resolved and lets the support team know. You can start a new
        ticket if the problem comes back.
      </p>

      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setPhase('cancelled')
            onResolve?.({ status: 'cancelled' })
          }}
          disabled={closing}
          className="flex-none"
        >
          Keep open
        </Button>
        <Button size="sm" onClick={handleConfirm} disabled={closing} className="flex-1">
          {closing ? (
            <Spinner className="size-4" />
          ) : (
            <>
              <CheckCircle2 className="size-3.5" aria-hidden="true" />
              Close ticket
            </>
          )}
        </Button>
      </div>
    </div>
  )
}
