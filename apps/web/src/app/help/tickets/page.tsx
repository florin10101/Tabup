import { HelpShell } from '@/components/help/help-shell'
import { TicketsList } from '@/components/help/tickets-list'

export default function TicketsPage() {
  return (
    <HelpShell title="My tickets" backHref="/settings" backLabel="Back to settings" narrow>
      <TicketsList />
    </HelpShell>
  )
}
