export type AssistantPageContext =
  | { type: 'home' }
  | { type: 'settings' }
  | { type: 'receipt'; id: string }
  | { type: 'signal'; id: string }
  | { type: 'signals' }
  | { type: 'help'; slug?: string; section?: string }
  | { type: 'support' }
  | { type: 'ticket'; id: string }

export type AssistantToolInvocation = {
  toolName: string
  toolCallId?: string
  /** Tool arguments from the model (needed to replay history into the API). */
  input?: unknown
  output: unknown
  /** Client-side resolution state persisted when the user confirms/dismisses an interactive card. */
  resolution?: Record<string, unknown>
}

export type AssistantChatAttachment = {
  id?: string
  mediaType: string
  filename?: string
  name?: string
  url: string
  size?: number
}

export type AssistantChatMessage = {
  id: string
  role: 'user' | 'assistant'
  content: string
  toolInvocations?: AssistantToolInvocation[]
  /** Data-URL files on the newest user turn (vision + create/attach tools). */
  attachments?: AssistantChatAttachment[]
}

export type ChatSessionKind = 'chat' | 'alert' | 'support'

export type ChatSessionRow = {
  id: string
  user_id: string
  kind: ChatSessionKind
  title: string
  monitor_id: string | null
  messages: AssistantChatMessage[]
  unread: boolean
  created_at: string
  last_message_at: string
}

export type AssistantReceipt = {
  id: string
  vendor: string
  date: string | null
  total: number
  type: 'expense' | 'return'
  tags: string[]
  group: string | null
  notes: string | null
  itemCount: number
  sampleItems: string[]
  hasFile: boolean
  filePath?: string | null
  thumbnailUrl?: string | null
  groupColor?: string | null
}
