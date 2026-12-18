'use client'

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, PenLine, Sparkles } from 'lucide-react'
import { NativeSlot } from '@/components/native/native-slot'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { useAssistantContext } from '@/lib/assistant/assistant-provider'
import { CATEGORY_LABELS, URGENCY_LABELS } from '@/lib/support/schema'
import { STATUS_HINTS, useTicket, type TicketComment } from '@/lib/support/use-tickets'
import { AttachmentThumb } from './attachment-image'
import { HelpShell } from './help-shell'
import { TicketCloseDialog } from './ticket-close-dialog'
import { TicketEditDialog } from './ticket-edit-dialog'
import { TicketStatusBadge, formatTicketDate } from './ticket-status-badge'
import { TicketUpdateForm } from './ticket-update-form'

function TicketShell({ footer, children }: { footer?: React.ReactNode; children: React.ReactNode }) {
  return (
    <HelpShell title="Ticket" backHref="/help/tickets" backLabel="Back to my tickets" footer={footer} narrow>
      {children}
    </HelpShell>
  )
}

function formatCommentTime(iso: string | null) {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function UpdatesThread({ comments }: { comments: TicketComment[] }) {
  if (comments.length === 0) return null

  return (
    <section aria-labelledby="ticket-updates" className="flex flex-col gap-2">
      <h3 id="ticket-updates" className="text-sm font-semibold text-muted-foreground">
        Updates
      </h3>
      <ul className="space-y-2">
        {comments.map((entry) => (
          <li
            key={entry.id || `${entry.created_at}-${entry.text.slice(0, 12)}`}
            className="rounded-xl border bg-card px-4 py-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>{entry.author_role === 'admin' ? 'Support team' : 'You'}</span>
              <span>{formatCommentTime(entry.created_at)}</span>
            </div>
            {entry.text.trim() ? (
              <p className="mt-1.5 whitespace-pre-wrap text-sm text-pretty">{entry.text}</p>
            ) : null}
            {entry.attachments?.length > 0 ? (
              <ul className="mt-2 flex flex-wrap gap-2">
                {entry.attachments.map((attachment) => (
                  <li key={attachment.pathname}>
                    <AttachmentThumb attachment={attachment} />
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  )
}

export function TicketDetail({ id }: { id: string }) {
  const { assistant } = useAssistantContext()
  const { ticket, error, isLoading } = useTicket(id)
  const [editing, setEditing] = useState(false)
  const [closing, setClosing] = useState(false)

  function openAssistant() {
    assistant.changeOpen(true)
    requestAnimationFrame(() => assistant.textareaRef.current?.focus())
  }

  if (isLoading) {
    return (
      <TicketShell>
        <div className="flex justify-center py-16">
          <Spinner className="size-6" />
        </div>
      </TicketShell>
    )
  }

  if (error || !ticket) {
    return (
      <TicketShell>
        <div className="flex flex-col items-center gap-3 py-16 text-center">
          <p className="text-sm text-muted-foreground">
            {error?.status === 404 ? "We couldn't find that ticket." : "We couldn't load this ticket."}
          </p>
          <Button variant="outline" asChild>
            <Link to="/help/tickets">Back to my tickets</Link>
          </Button>
        </div>
      </TicketShell>
    )
  }

  const details: [string, string][] = [
    ['Category', CATEGORY_LABELS[ticket.category]],
    ['Urgency', URGENCY_LABELS[ticket.urgency]],
    ['Sent', formatTicketDate(ticket.created_at)],
    ['Replies go to', ticket.contact_email],
  ]

  const footer = (
    <>
      {ticket.status === 'closed' ? (
        <span />
      ) : (
        <NativeSlot id="ticket.close" group="ticket.footer.leading" label="Close ticket" symbol="checkmark.circle" onPress={() => setClosing(true)}>
          <Button
            variant="ghost"
            className="gap-1.5 bg-muted/50"
            onClick={() => setClosing(true)}
            title="Mark this ticket as resolved"
          >
            <CheckCircle2 className="size-4" />
            Close ticket
          </Button>
        </NativeSlot>
      )}
      <div className="flex items-center gap-2">
        <NativeSlot id="ticket.askAI" group="ticket.footer.trailing" order={0} label="Ask AI" symbol="sparkles" onPress={openAssistant}>
          <Button variant="ghost" className="gap-1.5 bg-muted/50" onClick={openAssistant} title="Ask the assistant">
            <Sparkles className="size-4" />
            Ask AI
          </Button>
        </NativeSlot>
        {ticket.status === 'new' && (
          <NativeSlot id="ticket.edit" group="ticket.footer.trailing" order={1} label="Edit ticket" symbol="pencil" onPress={() => setEditing(true)}>
            <Button
              variant="ghost"
              size="icon"
              className="bg-muted/50"
              onClick={() => setEditing(true)}
              title="Edit ticket"
            >
              <PenLine className="size-4" />
              <span className="sr-only">Edit ticket</span>
            </Button>
          </NativeSlot>
        )}
      </div>
    </>
  )

  return (
    <TicketShell footer={footer}>
      <article className="flex flex-col gap-6">
        <header className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Ticket #{ticket.number}</span>
            <TicketStatusBadge status={ticket.status} />
          </div>
          <h2 className="text-balance text-2xl font-semibold tracking-tight">{ticket.subject}</h2>
          <p className="text-sm text-muted-foreground text-pretty">{STATUS_HINTS[ticket.status]}</p>
        </header>

        <section aria-labelledby="ticket-summary" className="flex flex-col gap-2">
          <h3 id="ticket-summary" className="text-sm font-semibold text-muted-foreground">
            What you sent
          </h3>
          <p className="whitespace-pre-wrap rounded-xl border bg-card p-4 text-sm text-pretty">
            {ticket.summary}
          </p>
        </section>

        <dl className="grid gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-2">
          {details.map(([label, value]) => (
            <div key={label} className="flex flex-col gap-0.5 bg-card px-4 py-3">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="break-words text-sm font-medium">{value}</dd>
            </div>
          ))}
        </dl>

        {ticket.attachments?.length > 0 && (
          <section aria-labelledby="ticket-screenshots" className="flex flex-col gap-2">
            <h3 id="ticket-screenshots" className="text-sm font-semibold text-muted-foreground">
              Screenshots
            </h3>
            <ul className="flex flex-wrap gap-2">
              {ticket.attachments.map((attachment) => (
                <li key={attachment.pathname}>
                  <AttachmentThumb attachment={attachment} />
                </li>
              ))}
            </ul>
          </section>
        )}

        <UpdatesThread comments={ticket.comments ?? []} />

        {ticket.status !== 'closed' ? <TicketUpdateForm ticketId={ticket.id} /> : null}

        <TicketEditDialog ticket={ticket} open={editing} onOpenChange={setEditing} />
        <TicketCloseDialog
          ticket={closing ? { id: ticket.id, number: ticket.number } : null}
          onOpenChange={setClosing}
        />
      </article>
    </TicketShell>
  )
}
