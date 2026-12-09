import { useParams } from 'react-router-dom'
import { TicketDetail } from '@/components/help/ticket-detail'

export default function TicketPage() {
  const { id } = useParams<{ id: string }>()
  if (!id) return null
  return <TicketDetail id={id} />
}
