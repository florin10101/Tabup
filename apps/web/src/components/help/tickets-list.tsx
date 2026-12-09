'use client'

import { useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ChevronRight, LifeBuoy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useAssistantContext } from '@/lib/assistant/assistant-provider'
import { CATEGORY_LABELS } from '@/lib/support/schema'
import { useTickets } from '@/lib/support/use-tickets'
import { TicketStatusBadge, formatTicketDate } from './ticket-status-badge'

export function TicketsList() {
  const navigate = useNavigate()
  const { assistant, isAuthed } = useAssistantContext()
  const { tickets, error, isLoading } = useTickets()

  useEffect(() => {
    if (!isAuthed) navigate('/auth/login', { replace: true })
  }, [isAuthed, navigate])

  if (isLoading) {
    return (
      <div className="flex justify-center py-16">
        <Spinner className="size-6" />
      </div>
    )
  }

  if (error) {
    return (
      <p className="py-16 text-center text-sm text-muted-foreground">
        We couldn&apos;t load your tickets. Please try again.
      </p>
    )
  }

  if (tickets.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border bg-card p-8 text-center">
        <p className="text-sm text-muted-foreground text-pretty">
          You haven&apos;t sent any tickets yet.
        </p>
        <Button onClick={() => assistant.openSupport()}>
          <LifeBuoy className="size-4" aria-hidden="true" />
          Contact support
        </Button>
      </div>
    )
  }

  return (
    <ul className="divide-y overflow-hidden rounded-xl border bg-card">
      {tickets.map((ticket) => (
        <li key={ticket.id}>
          <Link
            to={`/help/tickets/${ticket.id}`}
            className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/50"
          >
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate text-sm font-medium text-foreground">{ticket.subject}</span>
              <span className="text-xs text-muted-foreground">
                #{ticket.number} &middot; {CATEGORY_LABELS[ticket.category]} &middot;{' '}
                {formatTicketDate(ticket.created_at)}
              </span>
            </span>
            <TicketStatusBadge status={ticket.status} />
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  )
}
