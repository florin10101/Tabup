'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { ImageOff, ImagePlus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogBody,
  ResponsiveDialogFooter,
  ResponsiveDialogTitle,
  ResponsiveDialogConfirm,
} from '@/components/ui/responsive-dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { removeAttachment, uploadAttachment, validateAttachmentFile } from '@/lib/support/attachments-client'
import {
  ACCEPTED_ATTACHMENT_TYPES,
  CATEGORY_LABELS,
  MAX_ATTACHMENTS,
  TICKET_CATEGORIES,
  TICKET_URGENCIES,
  URGENCY_LABELS,
  type TicketAttachment,
  type TicketCategory,
  type TicketUrgency,
} from '@/lib/support/schema'
import { updateTicket, type TicketDetail } from '@/lib/support/use-tickets'
import { useAttachmentUrl } from './attachment-image'

interface TicketEditDialogProps {
  ticket: TicketDetail
  open: boolean
  onOpenChange: (open: boolean) => void
}

interface EditableAttachment {
  key: string
  status: 'uploading' | 'done'
  isNew: boolean
  preview?: string
  attachment?: TicketAttachment
}

function isValidDraft(draft: {
  subject: string
  summary: string
  category: TicketCategory
  urgency: TicketUrgency
}) {
  const subject = draft.subject.trim()
  const summary = draft.summary.trim()
  return (
    subject.length > 0 &&
    subject.length <= 200 &&
    summary.length > 0 &&
    summary.length <= 4000 &&
    (TICKET_CATEGORIES as readonly string[]).includes(draft.category) &&
    (TICKET_URGENCIES as readonly string[]).includes(draft.urgency)
  )
}

export function TicketEditDialog({ ticket, open, onOpenChange }: TicketEditDialogProps) {
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent height="full">
        <EditForm ticket={ticket} onDone={() => onOpenChange(false)} />
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}

function EditForm({ ticket, onDone }: { ticket: TicketDetail; onDone: () => void }) {
  const baseId = useId()
  const [subject, setSubject] = useState(ticket.subject)
  const [summary, setSummary] = useState(ticket.summary)
  const [category, setCategory] = useState<TicketCategory>(ticket.category)
  const [urgency, setUrgency] = useState<TicketUrgency>(ticket.urgency)
  const [saving, setSaving] = useState(false)
  const [files, setFiles] = useState<EditableAttachment[]>(() =>
    (ticket.attachments ?? []).map((attachment) => ({
      key: attachment.pathname,
      status: 'done' as const,
      isNew: false,
      attachment,
    })),
  )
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
  const attachments = files.flatMap((item) => (item.attachment ? [item.attachment] : []))

  const draft = { subject, summary, category, urgency }
  const isValid = isValidDraft(draft)
  const attachmentsUnchanged =
    attachments.length === (ticket.attachments ?? []).length &&
    attachments.every((attachment) =>
      (ticket.attachments ?? []).some((entry) => entry.pathname === attachment.pathname),
    )
  const isUnchanged =
    subject.trim() === ticket.subject &&
    summary.trim() === ticket.summary &&
    category === ticket.category &&
    urgency === ticket.urgency &&
    attachmentsUnchanged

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

  function handlePaste(event: React.ClipboardEvent) {
    const images = Array.from(event.clipboardData.files).filter((file) =>
      file.type.startsWith('image/'),
    )
    if (images.length === 0) return
    event.preventDefault()
    addFiles(images)
  }

  async function handleSave() {
    if (!isValid || uploading || saving) return
    setSaving(true)
    try {
      await updateTicket(ticket.id, {
        subject: subject.trim(),
        summary: summary.trim(),
        category,
        urgency,
        attachments,
      })
      savedRef.current = true
      toast.success('Ticket updated')
      onDone()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to save ticket')
      setSaving(false)
    }
  }

  return (
    <>
      <ResponsiveDialogHeader>
        <ResponsiveDialogTitle>Edit Ticket #{ticket.number}</ResponsiveDialogTitle>
      </ResponsiveDialogHeader>

      <ResponsiveDialogBody onPaste={handlePaste}>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${baseId}-subject`} className="text-xs">
            Subject
          </Label>
          <Input
            id={`${baseId}-subject`}
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            maxLength={200}
            disabled={saving}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${baseId}-summary`} className="text-xs">
            What happened
          </Label>
          <Textarea
            id={`${baseId}-summary`}
            value={summary}
            onChange={(event) => setSummary(event.target.value)}
            maxLength={4000}
            rows={6}
            disabled={saving}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${baseId}-category`} className="text-xs">
              Category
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
      </ResponsiveDialogBody>

      <ResponsiveDialogFooter>
        <Button variant="ghost" onClick={onDone} disabled={saving}>
          Cancel
        </Button>
        <ResponsiveDialogConfirm
          label="Save changes"
          onClick={handleSave}
          loading={saving}
          disabled={!isValid || isUnchanged || uploading}
        />
      </ResponsiveDialogFooter>
    </>
  )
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
