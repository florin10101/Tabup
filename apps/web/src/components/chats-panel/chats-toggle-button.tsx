import { History } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NativeSlot } from '@/components/native/native-slot'
import { useChatSessions } from '@/lib/assistant/use-chat-sessions'

/**
 * Header button that expands/collapses the chats panel (chat history +
 * signal-alert chats). Unread badge covers both manual and alert chats.
 */
export function ChatsToggleButton({
  enabled,
  open,
  hidden = false,
  onToggle,
}: {
  enabled: boolean
  open: boolean
  hidden?: boolean
  onToggle: () => void
}) {
  const { unreadCount } = useChatSessions(enabled)

  return (
    <NativeSlot
      id="header.chats"
      group="header.trailing"
      label={open ? 'Hide chat history' : 'Show chat history'}
      symbol="clock.arrow.circlepath"
      badge={unreadCount > 0}
      selected={open}
      hidden={hidden}
      onPress={onToggle}
    >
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
    </NativeSlot>
  )
}
