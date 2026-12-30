import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { NativeSlot } from '@/components/native/native-slot'
import { Spinner } from '@/components/ui/spinner'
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
import {
  useChatSessions,
  getChatSessionRequest,
  markChatSessionReadRequest,
  deleteChatSessionRequest,
} from '@/lib/assistant/use-chat-sessions'
import type { AssistantController } from '@/lib/assistant/use-assistant'
import type { ChatSessionRow } from '@/lib/assistant/types'
import { ChatSessionItem } from './chat-session-item'

/**
 * Lists every saved conversation - manual chats and signal-alert chats
 * alike - most recently active first. Clicking one loads it into the
 * assistant drawer as a continuable chat.
 */
export function ChatsPanel({
  assistant,
  enabled,
  onClose,
  nativeClose = false,
}: {
  assistant: AssistantController
  enabled: boolean
  onClose: () => void
  /** iOS full-screen chats overlay publishes the close button as native glass. */
  nativeClose?: boolean
}) {
  const { sessions, isLoading, mutate } = useChatSessions(enabled)
  const [scrolled, setScrolled] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<ChatSessionRow | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  async function handleSelect(session: ChatSessionRow) {
    let full: ChatSessionRow
    try {
      const result = await getChatSessionRequest(session.id)
      full = result.session
    } catch {
      toast.error("Couldn't open that chat")
      return
    }
    if (session.unread) {
      await markChatSessionReadRequest(session.id).catch(() => {})
      mutate()
    }
    assistant.loadSession(full)
    onClose()
  }

  function handleNewChat() {
    assistant.startNewChat()
    assistant.changeOpen(true)
    onClose()
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return
    setIsDeleting(true)
    try {
      await deleteChatSessionRequest(deleteTarget.id)
      mutate(
        (current) =>
          current
            ? {
                ...current,
                sessions: current.sessions.filter((s) => s.id !== deleteTarget.id),
                unreadCount: current.sessions.filter((s) => s.id !== deleteTarget.id && s.unread).length,
              }
            : current,
        { revalidate: false },
      )
      if (assistant.activeSessionId === deleteTarget.id) assistant.startNewChat()
      setDeleteTarget(null)
    } catch (error) {
      console.error('Failed to delete chat session:', error)
    } finally {
      setIsDeleting(false)
    }
  }

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-background">
      <div className={`shrink-0 bg-background pt-[env(safe-area-inset-top)] transition-all duration-200 ${scrolled ? 'border-b border-border' : ''}`}>
        <div className="flex items-center justify-between px-4 py-3">
          <h2 className="text-lg font-semibold">Chats</h2>
          <div className="flex items-center gap-1">
            <NativeSlot
              enabled={enabled}
              id="chats.new"
              group="chats.header"
              order={0}
              label="New chat"
              symbol="plus"
              onPress={handleNewChat}
            >
              <Button
                variant="ghost"
                size="sm"
                onClick={handleNewChat}
                aria-label="New chat"
                title="New chat"
                className="text-muted-foreground"
              >
                <Plus className="size-4" />
              </Button>
            </NativeSlot>
            <NativeSlot
              enabled={enabled}
              id="chats.close"
              group="chats.header"
              order={1}
              label="Close chats panel"
              symbol="xmark"
              hidden={!nativeClose}
              onPress={onClose}
            >
              <Button
                variant="ghost"
                size="sm"
                onClick={onClose}
                aria-label="Close chats panel"
                className="text-muted-foreground"
              >
                <X className="size-4" />
              </Button>
            </NativeSlot>
          </div>
        </div>
      </div>

      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 pt-2"
        onScroll={(e) => setScrolled((e.currentTarget as HTMLDivElement).scrollTop > 0)}
      >
        {isLoading ? (
          <div className="flex items-center justify-center py-12">
            <Spinner className="size-6" />
          </div>
        ) : sessions.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
            <p className="text-sm text-muted-foreground">No chats yet</p>
            <p className="text-pretty text-xs text-muted-foreground">
              Start a conversation with the assistant, or set up a signal — it will show up here.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            {sessions.map((session) => (
              <ChatSessionItem
                key={session.id}
                session={session}
                onClick={() => handleSelect(session)}
                onDeleteRequest={() => setDeleteTarget(session)}
                pendingDelete={deleteTarget?.id === session.id}
              />
            ))}
          </div>
        )}
      </div>

      <AlertDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Chat?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete &quot;{deleteTarget?.title || 'this chat'}&quot;. This action cannot be
              undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDelete}
              disabled={isDeleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isDeleting ? <Spinner className="mr-2 size-4" /> : null}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
