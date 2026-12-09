'use client'

import { ImagePlus } from 'lucide-react'

export function TicketScreenshotsAdded({
  ticket,
  added,
  total,
}: {
  ticket: { id: string; number: number }
  added: number
  total: number
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl border bg-card px-3 py-2.5 text-sm">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <ImagePlus className="size-4" aria-hidden="true" />
      </span>
      <p className="min-w-0 flex-1 text-pretty">
        Added {added} {added === 1 ? 'screenshot' : 'screenshots'} to ticket #{ticket.number}
        <span className="text-muted-foreground"> ({total} of 5)</span>
      </p>
    </div>
  )
}
