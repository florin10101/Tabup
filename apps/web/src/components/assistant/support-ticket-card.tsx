'use client'

/**
 * Editable ticket draft rendered when the assistant proposes a support ticket.
 * Nothing is submitted until the user confirms Send ticket.
 */

import { useEffect, useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { CheckCircle2, ImagePlus, LifeBuoy, Send, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useAssistantContext } from '@/lib/assistant/assistant-provider'
import { getAssistantAuthHeaders } from '@/lib/assistant/receipt-actions'
import { SUPPORT_GREETING_ID } from '@/lib/assistant/use-assistant'
import { removeAttachment, uploadAttachment, validateAttachmentFile } from '@/lib/support/attachments-client'
import {
  ACCEPTED_ATTACHMENT_TYPES,
  CATEGORY_LABELS,
  DEFAULT_TICKET_URGENCY,
  MAX_ATTACHMENTS,
  MAX_TRANSCRIPT_MESSAGES,
  SUPPORT_SLA_HOURS,
  TICKET_CATEGORIES,
  type TicketAttachment,
  type TicketCategory,
  type TicketDraft,
  type TranscriptMessage,
} from '@/lib/support/schema'

type Phase = 'editing' | 'sending' | 'sent' | 'dismissed'

interface DraftAttachment {
  key: string
  preview: string
  status: 'uploading' | 'done'
  attachment?: TicketAttachment
}

type SentTicket = { number: number; email: string }

export function SupportTicketCard({
  draft,
  resolution,
  onResolve,
}: {
  draft: TicketDraft
  resolution?: Record<string, unknown>
  onResolve?: (resolution: Record<string, unknown>) => void
}) {
  const { assistant } = useAssistantContext()
  const initialStatus = resolution?.status
  const [phase, setPhase] = useState<Phase>(
    initialStatus === 'sent' || initialStatus === 'dismissed' ? initialStatus : 'editing',
  )
  const [subject, setSubject] = useState(draft.subject)
  const [summary, setSummary] = useState(draft.summary)
  const [category, setCategory] = useState<TicketCategory>(draft.category)
  const [ticket, setTicket] = useState<SentTicket | null>(
    (resolution?.ticket as SentTicket | null) ?? null,
  )
  const [includeTranscript, setIncludeTranscript] = useState(true)
  const baseId = useId()
  const [files, setFiles] = useState<DraftAttachment[]>([])
  const fileInputRef = useRef<HTMLInputElement>(null)
  const filesRef = useRef(files)

  useEffect(() => {
    filesRef.current = files
  }, [files])

  useEffect(() => {
    return () => filesRef.current.forEach((item) => URL.revokeObjectURL(item.preview))
  }, [])

  const uploading = files.some((item) => item.status === 'uploading')
  const canSend = subject.trim().length > 0 && summary.trim().length > 0 && !uploading

  function addFiles(incoming: File[]) {
    const room = MAX_ATTACHMENTS - files.length
    if (room <= 0) {
      toast.error(`You can attach up to ${MAX_ATTACHMENTS} screenshots.`)
      return
    }

    const accepted: File[] = []
    for (const file of incoming) {
      const problem = validateAttachmentFile(file)
      if (problem) toast.error(problem)
      else accepted.push(file)
    }
    if (accepted.length > room) {
      toast.error(`Only the first ${room} could be added. The limit is ${MAX_ATTACHMENTS}.`)
    }

    for (const file of accepted.slice(0, room)) {
      const key = crypto.randomUUID()
      const preview = URL.createObjectURL(file)
      setFiles((current) => [...current, { key, preview, status: 'uploading' }])
      uploadAttachment(file)
        .then((attachment) =>
          setFiles((current) =>
            current.map((item) => (item.key === key ? { ...item, status: 'done', attachment } : item)),
          ),
        )
        .catch((error) => {
          URL.revokeObjectURL(preview)
          setFiles((current) => current.filter((item) => item.key !== key))
          toast.error(error instanceof Error ? error.message : "We couldn't upload that screenshot.")
        })
    }
  }

  function removeFile(key: string) {
    const item = files.find((entry) => entry.key === key)
    if (!item) return
    URL.revokeObjectURL(item.preview)
    if (item.attachment) void removeAttachment(item.attachment.pathname)
    setFiles((current) => current.filter((entry) => entry.key !== key))
  }

  function handleCancel() {
    files.forEach((item) => {
      URL.revokeObjectURL(item.preview)
      if (item.attachment) void removeAttachment(item.attachment.pathname)
    })
    setFiles([])
    setPhase('dismissed')
    onResolve?.({ status: 'dismissed' })
  }

  function handlePaste(event: React.ClipboardEvent) {
    const images = Array.from(event.clipboardData.files).filter((file) =>
      file.type.startsWith('image/'),
    )
    if (images.length === 0) return
    event.preventDefault()
    addFiles(images)
  }

  function buildTranscript(): TranscriptMessage[] {
    return assistant.messages
      .filter((message) => message.id !== SUPPORT_GREETING_ID)
      .map((message) => ({
        role: message.role === 'user' ? ('user' as const) : ('assistant' as const),
        text: String(message.content || '').slice(0, 4000),
      }))
      .filter((message) => message.text.trim().length > 0)
      .slice(-MAX_TRANSCRIPT_MESSAGES)
  }

  async function handleSend() {
    setPhase('sending')
    try {
      const headers = await getAssistantAuthHeaders()
      const response = await fetch('/api/support/tickets', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          subject: subject.trim(),
          summary: summary.trim(),
          category,
          urgency: DEFAULT_TICKET_URGENCY,
          attachments: files.flatMap((item) => (item.attachment ? [item.attachment] : [])),
          chatSessionId: assistant.activeSessionId,
          transcript: includeTranscript ? buildTranscript() : null,
          clientContext: {
            path: window.location.pathname,
            platform: navigator.userAgent.slice(0, 300),
            viewport: `${window.innerWidth}x${window.innerHeight}`,
          },
        }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(body.error || "We couldn't send your ticket. Please try again.")
      }
      files.forEach((item) => URL.revokeObjectURL(item.preview))
      setFiles([])
      setTicket(body.ticket)
      setPhase('sent')
      onResolve?.({ status: 'sent', ticket: body.ticket })
      assistant.appendAssistantMessage(
        `Your support ticket has been submitted. A Tab Up support representative will be in touch at ${body.ticket.email} within ${SUPPORT_SLA_HOURS} hours. If you think of anything else, just reply to the confirmation email.`,
      )
    } catch (error) {
      setPhase('editing')
      toast.error(error instanceof Error ? error.message : "We couldn't send your ticket. Please try again.")
    }
  }

  if (phase === 'dismissed') {
    return (
      <div className="flex w-fit items-center gap-1.5 rounded-full border border-border bg-muted px-2.5 py-1 text-xs text-muted-foreground">
        <X className="size-3" />
        <span>Ticket not sent</span>
      </div>
    )
  }

  if (phase === 'sent' && ticket) {
    return (
      <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-card p-4">
        <div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
          <CheckCircle2 className="size-4 text-primary" aria-hidden="true" />
          <span>Support ticket sent</span>
        </div>
        <p className="text-xs text-muted-foreground text-pretty">
          A Tab Up support representative will reach out to {ticket.email} within {SUPPORT_SLA_HOURS}{' '}
          hours. You can reply to the confirmation email to add more detail.
        </p>
      </div>
    )
  }

  const sending = phase === 'sending'

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4" onPaste={handlePaste}>
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <LifeBuoy className="size-3.5" aria-hidden="true" />
        <span>Review your ticket before sending</span>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${baseId}-subject`} className="text-xs">
          Subject
        </Label>
        <Input
          id={`${baseId}-subject`}
          value={subject}
          maxLength={200}
          disabled={sending}
          onChange={(event) => setSubject(event.target.value)}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${baseId}-summary`} className="text-xs">
          What needs help
        </Label>
        <Textarea
          id={`${baseId}-summary`}
          value={summary}
          maxLength={4000}
          rows={4}
          placeholder="Describe what's going wrong and what you expected to happen."
          disabled={sending}
          onChange={(event) => setSummary(event.target.value)}
          className="text-sm"
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${baseId}-category`} className="text-xs">
          Topic
        </Label>
        <Select
          value={category}
          onValueChange={(value) => setCategory(value as TicketCategory)}
          disabled={sending}
        >
          <SelectTrigger id={`${baseId}-category`} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TICKET_CATEGORIES.map((value) => (
              <SelectItem key={value} value={value}>
                {CATEGORY_LABELS[value]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-xs font-medium leading-none">
          Screenshots <span className="font-normal text-muted-foreground">(optional)</span>
        </span>
        {files.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {files.map((item) => (
              <li
                key={item.key}
                className="relative size-16 overflow-hidden rounded-lg border border-border bg-muted"
              >
                <img src={item.preview} alt="Screenshot to attach" className="size-full object-cover" />
                {item.status === 'uploading' ? (
                  <div className="absolute inset-0 flex items-center justify-center bg-background/60">
                    <Spinner className="size-4" />
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => removeFile(item.key)}
                    disabled={sending}
                    aria-label="Remove screenshot"
                    className="absolute right-0.5 top-0.5 flex size-5 items-center justify-center rounded-full bg-background/90 text-foreground shadow-sm transition-colors hover:bg-background"
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="w-fit gap-1.5"
          disabled={sending || files.length >= MAX_ATTACHMENTS}
          onClick={() => fileInputRef.current?.click()}
        >
          <ImagePlus className="size-3.5" aria-hidden="true" />
          Add screenshots
        </Button>
        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPTED_ATTACHMENT_TYPES.join(',')}
          multiple
          tabIndex={-1}
          className="sr-only"
          aria-label="Choose screenshots to attach"
          onChange={(event) => {
            addFiles(Array.from(event.target.files ?? []))
            event.target.value = ''
          }}
        />
        <p className="text-xs text-muted-foreground">
          Paste or choose up to {MAX_ATTACHMENTS} images, 5 MB each.
        </p>
      </div>

      <label className="flex items-start gap-2 text-xs text-muted-foreground">
        <input
          type="checkbox"
          checked={includeTranscript}
          disabled={sending}
          onChange={(event) => setIncludeTranscript(event.target.checked)}
          className="mt-0.5 size-3.5 accent-primary"
        />
        <span className="text-pretty">
          Include this conversation and a snapshot of my account setup so the team doesn&apos;t have to
          ask again.
        </span>
      </label>

      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={handleCancel}
          disabled={sending || uploading}
          className="flex-none"
        >
          Cancel
        </Button>
        <Button size="sm" onClick={handleSend} disabled={sending || !canSend} className="flex-1">
          {sending ? (
            <Spinner className="size-4" />
          ) : (
            <>
              <Send className="size-3.5" aria-hidden="true" />
              Send ticket
            </>
          )}
        </Button>
      </div>
    </div>
  )
}
