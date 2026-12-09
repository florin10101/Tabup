import { History } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useChatSessions } from '@/lib/assistant/use-chat-sessions'

/**
 * Header button that expands/collapses the chats panel (chat history +
 * signal-alert chats). Unread badge covers both manual and alert chats.
 */
export function ChatsToggleButton({
  enabled,
  open,
  onToggle,
}: {
  enabled: boolean
  open: boolean
  onToggle: () => void
}) {
  const { unreadCount } = useChatSessions(enabled)

  return (
    <Button variant="ghost" size="sm" className="relative" onClick={onToggle} aria-pressed={open}>
      <History className="size-4" />
      {unreadCount > 0 && (
        <span
          aria-hidden="true"
          className="absolute right-0 top-0 size-2.5 rounded-full bg-destructive"
        />
      )}
      <span className="sr-only">{open ? 'Hide chat history' : 'Show chat history'}</span>
    </Button>
  )
}
