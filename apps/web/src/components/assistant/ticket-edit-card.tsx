'use client'

/**
 * Editable card when the assistant proposes changes to an existing ticket.
 */

import { useEffect, useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { CheckCircle2, ImageOff, ImagePlus, Pencil, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  fetchAttachmentBlob,
  removeAttachment,
  uploadAttachment,
  validateAttachmentFile,
} from '@/lib/support/attachments-client'
import { updateTicket } from '@/lib/support/use-tickets'
import {
  ACCEPTED_ATTACHMENT_TYPES,
  CATEGORY_LABELS,
  MAX_ATTACHMENTS,
  TICKET_CATEGORIES,
  TICKET_URGENCIES,
  URGENCY_LABELS,
  type TicketAttachment,
  type TicketCategory,
  type TicketDraft,
  type TicketUrgency,
} from '@/lib/support/schema'

type Phase = 'editing' | 'saving' | 'saved' | 'dismissed'

interface EditableAttachment {
  key: string
  status: 'uploading' | 'done'
  isNew: boolean
  preview?: string
  attachment?: TicketAttachment
}

function useAttachmentUrl(pathname: string) {
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let revoked: string | null = null
    let cancelled = false
    setUrl(null)
    setFailed(false)
    fetchAttachmentBlob(pathname)
      .then((blob) => {
        if (cancelled) return
        const objectUrl = URL.createObjectURL(blob)
        revoked = objectUrl
        setUrl(objectUrl)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
      if (revoked) URL.revokeObjectURL(revoked)
    }
  }, [pathname])

  return { url, failed }
}

function SavedThumb({ attachment }: { attachment: TicketAttachment }) {
  const { url, failed } = useAttachmentUrl(attachment.pathname)

  if (failed) {
    return (
      <div className="flex size-full items-center justify-center text-muted-foreground">
        <ImageOff className="size-4" aria-hidden="true" />
        <span className="sr-only">Screenshot unavailable</span>
      </div>
    )
  }
  if (!url) return <Skeleton className="size-full rounded-none" />
  return <img src={url} alt={attachment.filename} className="size-full object-cover" />
}

export function TicketEditCard({
  ticket,
  draft,
  resolution,
  onResolve,
}: {
  ticket: { id: string; number: number; attachments?: TicketAttachment[] }
  draft: TicketDraft
  resolution?: Record<string, unknown>
  onResolve?: (resolution: Record<string, unknown>) => void
}) {
  const initialStatus = resolution?.status
  const [phase, setPhase] = useState<Phase>(
    initialStatus === 'saved' || initialStatus === 'dismissed' ? initialStatus : 'editing',
  )
  const [subject, setSubject] = useState(draft.subject)
  const [summary, setSummary] = useState(draft.summary)
  const [category, setCategory] = useState<TicketCategory>(draft.category)
  const [urgency, setUrgency] = useState<TicketUrgency>(draft.urgency)
  const [files, setFiles] = useState<EditableAttachment[]>(() =>
    (ticket.attachments ?? []).map((attachment) => ({
      key: attachment.pathname,
      status: 'done' as const,
      isNew: false,
      attachment,
    })),
  )
  const baseId = useId()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const filesRef = useRef(files)
  const savedRef = useRef(false)

  useEffect(() => {
    filesRef.current = files
  }, [files])

  useEffect(() => {
    return () => {
      for (const item of filesRef.current) {
        if (item.preview) URL.revokeObjectURL(item.preview)
        if (item.isNew && item.attachment && !savedRef.current) {
          void removeAttachment(item.attachment.pathname)
        }
      }
    }
  }, [])

  const uploading = files.some((item) => item.status === 'uploading')
  const canSave = subject.trim().length > 0 && summary.trim().length > 0 && !uploading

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
      setFiles((current) => [...current, { key, preview, status: 'uploading', isNew: true }])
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
    if (item.preview) URL.revokeObjectURL(item.preview)
    if (item.isNew && item.attachment) void removeAttachment(item.attachment.pathname)
    setFiles((current) => current.filter((entry) => entry.key !== key))
  }

  function handleCancel() {
    for (const item of files) {
      if (item.preview) URL.revokeObjectURL(item.preview)
      if (item.isNew && item.attachment) void removeAttachment(item.attachment.pathname)
    }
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

  async function handleSave() {
    setPhase('saving')
    try {
      await updateTicket(ticket.id, {
        subject: subject.trim(),
        summary: summary.trim(),
        category,
        urgency,
        attachments: files.flatMap((item) => (item.attachment ? [item.attachment] : [])),
      })
      savedRef.current = true
      setPhase('saved')
      onResolve?.({ status: 'saved' })
    } catch (error) {
      setPhase('editing')
      toast.error(
        error instanceof Error ? error.message : "We couldn't save your changes. Please try again.",
      )
    }
  }

  if (phase === 'dismissed') {
    return (
      <div className="flex w-fit items-center gap-1.5 rounded-full border border-border bg-muted px-2.5 py-1 text-xs text-muted-foreground">
        <X className="size-3" />
        <span>Changes not saved</span>
      </div>
    )
  }

  if (phase === 'saved') {
    return (
      <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-card p-4">
        <div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
          <CheckCircle2 className="size-4 text-primary" aria-hidden="true" />
          <span>Ticket #{ticket.number} updated</span>
        </div>
        <p className="text-xs text-muted-foreground text-pretty">
          The support team has been told about the change.
        </p>
      </div>
    )
  }

  const saving = phase === 'saving'

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4" onPaste={handlePaste}>
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Pencil className="size-3.5" aria-hidden="true" />
        <span>Review your changes to ticket #{ticket.number}</span>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${baseId}-subject`} className="text-xs">
          Subject
        </Label>
        <Input
          id={`${baseId}-subject`}
          value={subject}
          maxLength={200}
          disabled={saving}
          onChange={(event) => setSubject(event.target.value)}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${baseId}-summary`} className="text-xs">
          What&apos;s happening
        </Label>
        <Textarea
          id={`${baseId}-summary`}
          value={summary}
          maxLength={4000}
          rows={6}
          disabled={saving}
          onChange={(event) => setSummary(event.target.value)}
          className="text-sm"
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${baseId}-category`} className="text-xs">
            Topic
          </Label>
          <Select
            value={category}
            onValueChange={(value) => setCategory(value as TicketCategory)}
            disabled={saving}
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

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${baseId}-urgency`} className="text-xs">
            Urgency
          </Label>
          <Select
            value={urgency}
            onValueChange={(value) => setUrgency(value as TicketUrgency)}
            disabled={saving}
          >
            <SelectTrigger id={`${baseId}-urgency`} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TICKET_URGENCIES.map((value) => (
                <SelectItem key={value} value={value}>
                  {URGENCY_LABELS[value]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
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
                {item.preview ? (
                  <img src={item.preview} alt="Screenshot to attach" className="size-full object-cover" />
                ) : item.attachment ? (
                  <SavedThumb attachment={item.attachment} />
                ) : null}
                {item.status === 'uploading' ? (
                  <div className="absolute inset-0 flex items-center justify-center bg-background/60">
                    <Spinner className="size-4" />
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => removeFile(item.key)}
                    disabled={saving}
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
          disabled={saving || files.length >= MAX_ATTACHMENTS}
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

      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="sm"
          onClick={handleCancel}
          disabled={saving || uploading}
          className="flex-none"
        >
          Cancel
        </Button>
        <Button size="sm" onClick={handleSave} disabled={saving || !canSave} className="flex-1">
          {saving ? <Spinner className="size-4" /> : 'Save changes'}
        </Button>
      </div>
    </div>
  )
}
