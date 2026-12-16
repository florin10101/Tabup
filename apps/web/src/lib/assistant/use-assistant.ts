import { useCallback, useEffect, useRef, useState } from 'react'
import { getAssistantAuthHeaders } from './receipt-actions'
import { clearPersistedChat, loadPersistedChat, savePersistedChat } from './chat-persistence'
import { notifyReceiptChangesFromTools } from './receipt-sync'
import { createChatSessionRequest, updateChatSessionRequest } from './use-chat-sessions'
import { ACCEPTED_FILE_TYPES, MAX_FILE_SIZE_BYTES } from '@/lib/receipt-schema'
import { emitLimitReached, isLimitReachedPayload } from '@/lib/billing/limit-events'
import type {
  AssistantChatAttachment,
  AssistantChatMessage,
  AssistantPageContext,
  ChatSessionRow,
} from './types'

const MAX_ATTACHMENTS = 4
const MAX_TOTAL_ATTACHMENT_BYTES = 24 * 1024 * 1024

/** Local greeting seeded by openSupport(); excluded from ticket transcripts. */
export const SUPPORT_GREETING_ID = 'support-greeting'

/** Support mode normally pins the context to plain "support", but a ticket the
 * user has open stays visible so the agent keeps knowing which one it is. */
function withSupportMode(context: AssistantPageContext, supportMode: boolean): AssistantPageContext {
  if (context.type === 'ticket') return context
  return supportMode ? { type: 'support' } : context
}

export type PendingAttachment = {
  id: string
  name: string
  mediaType: string
  url: string
  size: number
}

function createId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

/** Strip bulky data-URLs from older turns before persisting / replaying. */
function stripStaleAttachments(messages: AssistantChatMessage[]): AssistantChatMessage[] {
  if (messages.length === 0) return messages
  let lastUserIndex = -1
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user') {
      lastUserIndex = i
      break
    }
  }
  return messages.map((message, index) => {
    if (message.role !== 'user' || !message.attachments?.length) return message
    if (index === lastUserIndex) return message
    const { attachments: _omit, ...rest } = message
    return rest
  })
}

/** Payload sent to the backend - keeps tool history + current-turn attachments. */
function toApiMessages(messages: AssistantChatMessage[]) {
  const prepared = stripStaleAttachments(messages)
  return prepared.map(({ role, content, toolInvocations, attachments }) => ({
    role,
    content,
    ...(toolInvocations?.length
      ? {
          toolInvocations: toolInvocations.map(({ resolution: _omit, ...rest }) => rest),
        }
      : {}),
    ...(attachments?.length
      ? {
          attachments: attachments.map((a) => ({
            mediaType: a.mediaType,
            filename: a.filename || a.name,
            url: a.url,
          })),
        }
      : {}),
  }))
}

/** Best-effort plain-text summary of a message, for using as a saved
 * session's title (truncated to keep the chats panel list scannable). */
function summarizeMessage(message: AssistantChatMessage | undefined): string {
  const text = message?.content?.trim()
  return text ? text.slice(0, 80) : 'New chat'
}

export function useAssistant({
  onSessionsChanged,
}: { onSessionsChanged?: () => void } = {}) {
  const [open, setOpen] = useState(false)
  const [input, setInput] = useState('')
  const [messages, setMessages] = useState<AssistantChatMessage[]>([])
  const [status, setStatus] = useState<'ready' | 'submitted' | 'error'>('ready')
  const [error, setError] = useState<Error | undefined>()
  const [chatScrolled, setChatScrolled] = useState(false)
  const [pageContext, setPageContext] = useState<AssistantPageContext>({ type: 'home' })
  const [attachments, setAttachments] = useState<PendingAttachment[]>([])
  const [attachmentError, setAttachmentError] = useState<string | null>(null)

  const attachmentsRef = useRef<PendingAttachment[]>([])
  attachmentsRef.current = attachments

  // The saved chat_sessions row backing the current conversation, if any -
  // created lazily on the first finished turn rather than up front.
  const [activeSessionId, setActiveSessionIdState] = useState<string | null>(null)
  const activeSessionIdRef = useRef<string | null>(null)
  const setActiveSessionId = useCallback((id: string | null) => {
    activeSessionIdRef.current = id
    setActiveSessionIdState(id)
  }, [])

  // How many messages have already been persisted for the active session,
  // so the save effect below only fires when there's something new to write.
  const persistedMessageCountRef = useRef(0)

  // The signal this conversation is about, set when loading an alert chat.
  const [activeMonitorId, setActiveMonitorId] = useState<string | null>(null)

  // Whether the current conversation was opened from the chats panel -
  // drives the back button in the panel header.
  const [openedFromChats, setOpenedFromChats] = useState(false)

  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const [supportMode, setSupportMode] = useState(false)
  const pageContextRef = useRef(pageContext)
  const abortRef = useRef<AbortController | null>(null)
  const supportChatRef = useRef(false)
  const lastUserMessageRef = useRef<string | null>(null)
  const onSessionsChangedRef = useRef(onSessionsChanged)
  onSessionsChangedRef.current = onSessionsChanged

  const setSupportChat = useCallback((next: boolean) => {
    supportChatRef.current = next
    setSupportMode(next)
  }, [])

  const resolvedPageContext = withSupportMode(pageContext, supportMode)

  useEffect(() => {
    pageContextRef.current = resolvedPageContext
  }, [resolvedPageContext])

  const busy = status === 'submitted'

  const addAttachments = useCallback(async (files: FileList | File[]) => {
    const list = Array.from(files)
    if (list.length === 0) return

    let nextError: string | null = null
    const accepted: File[] = []
    for (const file of list) {
      if (!ACCEPTED_FILE_TYPES.includes(file.type)) {
        nextError = 'Only images and PDFs can be attached.'
        continue
      }
      if (file.size > MAX_FILE_SIZE_BYTES) {
        nextError = `${file.name} is too large (max ${Math.round(MAX_FILE_SIZE_BYTES / (1024 * 1024))}MB).`
        continue
      }
      accepted.push(file)
    }

    const remainingSlots = Math.max(0, MAX_ATTACHMENTS - attachmentsRef.current.length)
    const toRead = accepted.slice(0, remainingSlots)
    if (accepted.length > toRead.length) {
      nextError = `You can attach up to ${MAX_ATTACHMENTS} files at a time.`
    }

    const read = await Promise.all(
      toRead.map(async (file) => {
        try {
          const url = await readFileAsDataUrl(file)
          return {
            id: createId(),
            name: file.name,
            mediaType: file.type,
            url,
            size: file.size,
          } satisfies PendingAttachment
        } catch {
          return null
        }
      }),
    )
    const successful = read.filter((r): r is PendingAttachment => r !== null)

    const currentSize = attachmentsRef.current.reduce((sum, a) => sum + a.size, 0)
    let runningSize = currentSize
    const withinBudget: PendingAttachment[] = []
    for (const attachment of successful) {
      if (runningSize + attachment.size > MAX_TOTAL_ATTACHMENT_BYTES) {
        nextError = 'These files are too large to attach together.'
        continue
      }
      runningSize += attachment.size
      withinBudget.push(attachment)
    }

    setAttachmentError(nextError)
    if (withinBudget.length > 0) {
      setAttachments((current) => [...current, ...withinBudget])
    }
  }, [])

  const removeAttachment = useCallback((id: string) => {
    setAttachments((current) => current.filter((a) => a.id !== id))
    setAttachmentError(null)
  }, [])

  // Closing the assistant starts a fresh conversation next time it's
  // opened - the transcript is already saved to Firestore, so this only
  // resets the local/ephemeral display state.
  const changeOpen = useCallback(
    (next: boolean) => {
      // Opening fresh (closed -> open) always starts from a clean slate for
      // the back button - anyone who actually wants it shown (loadSession)
      // sets openedFromChats right after calling changeOpen.
      if (next && !open) setOpenedFromChats(false)
      setOpen(next)
      if (!next) {
        abortRef.current?.abort()
        abortRef.current = null
        setMessages([])
        setInput('')
        setAttachments([])
        setAttachmentError(null)
        setError(undefined)
        setStatus('ready')
        setChatScrolled(false)
        setActiveSessionId(null)
        setActiveMonitorId(null)
        setOpenedFromChats(false)
        persistedMessageCountRef.current = 0
        lastUserMessageRef.current = null
        setSupportChat(false)
        clearPersistedChat()
      }
    },
    [open, setActiveSessionId, setSupportChat],
  )

  const restoredRef = useRef(false)
  useEffect(() => {
    if (restoredRef.current) return
    restoredRef.current = true
    const saved = loadPersistedChat()
    if (!saved) return
    setMessages(stripStaleAttachments(saved.messages))
    if (saved.messages.some((message) => message.id === SUPPORT_GREETING_ID)) setSupportChat(true)
    if (saved.sessionId) {
      setActiveSessionId(saved.sessionId)
      persistedMessageCountRef.current = saved.messages.length
    }
    if (saved.monitorId) setActiveMonitorId(saved.monitorId)
    if (saved.open) changeOpen(true)
  }, [changeOpen, setActiveSessionId, setSupportChat])

  useEffect(() => {
    if (!restoredRef.current) return
    savePersistedChat({
      messages: stripStaleAttachments(messages),
      open,
      sessionId: activeSessionId,
      monitorId: activeMonitorId,
    })
  }, [messages, open, activeSessionId, activeMonitorId])

  // Saves the current transcript to a chat_sessions row once a turn
  // finishes (never mid-request) - creating the row on the first turn and
  // updating it in place afterward.
  useEffect(() => {
    if (busy) return
    if (messages.length === 0) return
    if (messages.length === persistedMessageCountRef.current) return
    persistedMessageCountRef.current = messages.length

    ;(async () => {
      try {
        const messagesToPersist = stripStaleAttachments(messages)
        if (!activeSessionIdRef.current) {
          const firstUserMessage = messages.find((m) => m.role === 'user')
          const pageType = pageContextRef.current.type
          const { session } = await createChatSessionRequest({
            kind:
              supportChatRef.current || pageType === 'support' || pageType === 'ticket'
                ? 'support'
                : 'chat',
            title: summarizeMessage(firstUserMessage),
            messages: messagesToPersist,
          })
          setActiveSessionId(session.id)
        } else {
          await updateChatSessionRequest({
            id: activeSessionIdRef.current,
            messages: messagesToPersist,
          })
        }
        onSessionsChangedRef.current?.()
      } catch (err) {
        console.error('[assistant] failed to save chat session:', err)
      }
    })()
  }, [messages, busy, setActiveSessionId])

  const startNewChat = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    setMessages([])
    setInput('')
    setAttachments([])
    setAttachmentError(null)
    setError(undefined)
    setStatus('ready')
    setChatScrolled(false)
    setActiveSessionId(null)
    setActiveMonitorId(null)
    persistedMessageCountRef.current = 0
    lastUserMessageRef.current = null
    clearPersistedChat()
    setSupportChat(false)
    textareaRef.current?.focus()
  }, [setActiveSessionId, setSupportChat])

  // Starts a fresh Contact support conversation with a local greeting (no
  // model call), so the user lands in a normal chat they can type into.
  const openSupport = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    setActiveSessionId(null)
    setActiveMonitorId(null)
    setAttachments([])
    setAttachmentError(null)
    setError(undefined)
    setStatus('ready')
    setInput('')
    setChatScrolled(false)
    persistedMessageCountRef.current = 0
    lastUserMessageRef.current = null
    clearPersistedChat()
    setSupportChat(true)
    setPageContext({ type: 'support' })
    setMessages([
      {
        id: SUPPORT_GREETING_ID,
        role: 'assistant',
        content:
          "Hi, how can I help? Tell me what's going on and I'll look into it. If I can't sort it out, I can send a support ticket to our team for you.",
      },
    ])
    changeOpen(true)
    setOpenedFromChats(false)
  }, [changeOpen, setActiveSessionId, setSupportChat])

  const appendAssistantMessage = useCallback((content: string) => {
    setMessages((current) => [
      ...current,
      {
        id: createId(),
        role: 'assistant' as const,
        content,
      },
    ])
  }, [])

  const resolveToolInvocation = useCallback(
    (messageId: string, invocationIndex: number, resolution: Record<string, unknown>) => {
      persistedMessageCountRef.current = -1
      setMessages((current) =>
        current.map((message) => {
          if (message.id !== messageId || !message.toolInvocations?.[invocationIndex]) {
            return message
          }
          const nextInvocations = message.toolInvocations.map((invocation, index) =>
            index === invocationIndex ? { ...invocation, resolution } : invocation,
          )
          return { ...message, toolInvocations: nextInvocations }
        }),
      )
    },
    [],
  )

  // Opens a previously saved session (from the chats panel) into the
  // assistant drawer, replacing whatever conversation is currently shown.
  const loadSession = useCallback(
    (session: ChatSessionRow) => {
      abortRef.current?.abort()
      abortRef.current = null
      setActiveSessionId(session.id)
      setActiveMonitorId(session.monitor_id)
      persistedMessageCountRef.current = session.messages.length
      const isSupport = session.kind === 'support'
      setSupportChat(isSupport)
      if (isSupport) setPageContext({ type: 'support' })
      setMessages(stripStaleAttachments(session.messages))
      setInput('')
      setAttachments([])
      setAttachmentError(null)
      setError(undefined)
      setStatus('ready')
      setChatScrolled(false)
      const lastUser = [...session.messages].reverse().find((m) => m.role === 'user')
      lastUserMessageRef.current = lastUser?.content ?? null
      changeOpen(true)
      // Runs after changeOpen(true) above, so its own reset-on-fresh-open
      // has already landed in the same batch - this write is what makes
      // the final value true.
      setOpenedFromChats(true)
    },
    [changeOpen, setActiveSessionId, setSupportChat],
  )

  const sendMessages = useCallback(async (nextMessages: AssistantChatMessage[]) => {
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    setStatus('submitted')
    setError(undefined)

    try {
      const headers = await getAssistantAuthHeaders()
      const response = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          messages: toApiMessages(nextMessages),
          pageContext: pageContextRef.current,
          support: supportChatRef.current,
        }),
      })

      const body = await response.json().catch(() => ({}))
      if (response.status === 402 && isLimitReachedPayload(body)) {
        emitLimitReached(body)
        const limitError = new Error(body.message)
        ;(limitError as Error & { limit?: typeof body }).limit = body
        throw limitError
      }
      if (!response.ok) {
        throw new Error(body.error || 'Assistant chat failed')
      }

      const reply = typeof body.reply === 'string' ? body.reply : ''
      const toolInvocations = Array.isArray(body.toolInvocations) ? body.toolInvocations : []
      for (const tool of toolInvocations) {
        const limit = (tool as { output?: { limitReached?: unknown } }).output?.limitReached
        if (isLimitReachedPayload(limit)) emitLimitReached(limit)
      }

      // Keep open receipt detail / home lists in sync with write tools.
      notifyReceiptChangesFromTools(toolInvocations)

      setMessages((current) => [
        ...current,
        {
          id: createId(),
          role: 'assistant',
          content: reply,
          toolInvocations,
        },
      ])
      setStatus('ready')
    } catch (err) {
      if (controller.signal.aborted) return
      const nextError = err instanceof Error ? err : new Error('Assistant chat failed')
      setError(nextError)
      setStatus('error')
    } finally {
      if (abortRef.current === controller) abortRef.current = null
    }
  }, [])

  const submit = useCallback(
    async (text: string) => {
      const trimmed = text.trim()
      const pending = attachmentsRef.current
      if ((!trimmed && pending.length === 0) || status === 'submitted') return

      lastUserMessageRef.current = trimmed || (pending.length ? '(attachment)' : '')
      const chatAttachments: AssistantChatAttachment[] = pending.map((a) => ({
        id: a.id,
        mediaType: a.mediaType,
        filename: a.name,
        name: a.name,
        url: a.url,
        size: a.size,
      }))
      const userMessage: AssistantChatMessage = {
        id: createId(),
        role: 'user',
        content: trimmed,
        ...(chatAttachments.length ? { attachments: chatAttachments } : {}),
      }
      const nextMessages = [...messages, userMessage]
      setMessages(nextMessages)
      setInput('')
      setAttachments([])
      setAttachmentError(null)
      if (!open) changeOpen(true)
      await sendMessages(nextMessages)
    },
    [messages, sendMessages, status, open, changeOpen],
  )

  const regenerate = useCallback(async () => {
    const lastUser = lastUserMessageRef.current
    if (!lastUser && messages.every((m) => m.role !== 'user')) return

    // Drop trailing assistant/error turn and resend from last user message.
    let nextMessages = [...messages]
    while (nextMessages.length > 0 && nextMessages[nextMessages.length - 1].role === 'assistant') {
      nextMessages.pop()
    }
    if (nextMessages.length === 0 || nextMessages[nextMessages.length - 1].role !== 'user') {
      const userMessage: AssistantChatMessage = {
        id: createId(),
        role: 'user',
        content: lastUser || '',
      }
      nextMessages = [...nextMessages, userMessage]
    }
    setMessages(nextMessages)
    await sendMessages(nextMessages)
  }, [messages, sendMessages])

  const stop = useCallback(() => {
    abortRef.current?.abort()
    abortRef.current = null
    setStatus('ready')
  }, [])

  return {
    open,
    changeOpen,
    input,
    setInput,
    textareaRef,
    messages,
    status,
    busy,
    error,
    chatScrolled,
    setChatScrolled,
    hasConversation: messages.length > 0,
    startNewChat,
    openSupport,
    appendAssistantMessage,
    resolveToolInvocation,
    loadSession,
    submit,
    regenerate,
    stop,
    pageContext: resolvedPageContext,
    setPageContext,
    activeSessionId,
    activeMonitorId,
    openedFromChats,
    attachments,
    attachmentError,
    addAttachments,
    removeAttachment,
  }
}

export type AssistantController = ReturnType<typeof useAssistant>
