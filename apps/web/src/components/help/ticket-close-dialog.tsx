'use client'

import { useState } from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Spinner } from '@/components/ui/spinner'
import { closeTicket } from '@/lib/support/use-tickets'

interface TicketCloseDialogProps {
  ticket: { id: string; number: number } | null
  onOpenChange: (open: boolean) => void
  onClosed?: () => void
}

export function TicketCloseDialog({ ticket, onOpenChange, onClosed }: TicketCloseDialogProps) {
  const [closing, setClosing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function handleOpenChange(open: boolean) {
    if (closing) return
    if (!open) setError(null)
    onOpenChange(open)
  }

  async function handleClose(event: React.MouseEvent) {
    event.preventDefault()
    if (!ticket || closing) return
    setClosing(true)
    setError(null)
    try {
      await closeTicket(ticket.id)
      setClosing(false)
      onOpenChange(false)
      onClosed?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : "We couldn't close this ticket. Please try again.")
      setClosing(false)
    }
  }

  return (
    <AlertDialog open={ticket !== null} onOpenChange={handleOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Close Ticket #{ticket?.number}?</AlertDialogTitle>
          <AlertDialogDescription>
            Close it if the problem is resolved or you no longer need help. It stays in your list, and
            you can start a new ticket if the problem comes back.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={closing}>Keep open</AlertDialogCancel>
          <AlertDialogAction onClick={handleClose} disabled={closing}>
            {closing && <Spinner className="size-4" />}
            Close ticket
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
