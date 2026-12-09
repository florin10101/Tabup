'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { ImagePlus, Send, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { removeAttachment, uploadAttachment, validateAttachmentFile } from '@/lib/support/attachments-client'
import { ACCEPTED_ATTACHMENT_TYPES, MAX_ATTACHMENTS, type TicketAttachment } from '@/lib/support/schema'
import { sendTicketUpdate } from '@/lib/support/use-tickets'

interface DraftAttachment {
  key: string
  preview: string
  status: 'uploading' | 'done'
  attachment?: TicketAttachment
}

export function TicketUpdateForm({ ticketId }: { ticketId: string }) {
  const baseId = useId()
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [files, setFiles] = useState<DraftAttachment[]>([])
  const fileInputRef = useRef<HTMLInputElement>(null)
  const filesRef = useRef(files)
  const sentRef = useRef(false)

  useEffect(() => {
    filesRef.current = files
  }, [files])

  useEffect(() => {
    return () => {
      for (const item of filesRef.current) {
        URL.revokeObjectURL(item.preview)
        if (!sentRef.current && item.attachment) void removeAttachment(item.attachment.pathname)
      }
    }
  }, [])

  const uploading = files.some((item) => item.status === 'uploading')
  const attachments = files.flatMap((item) => (item.attachment ? [item.attachment] : []))
  const canSend = text.trim().length > 0 && !uploading && !sending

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

  function handlePaste(event: React.ClipboardEvent) {
    const images = Array.from(event.clipboardData.files).filter((file) =>
      file.type.startsWith('image/'),
    )
    if (images.length === 0) return
    event.preventDefault()
    addFiles(images)
  }

  async function handleSend() {
    if (!canSend) return
    setSending(true)
    try {
      await sendTicketUpdate(ticketId, {
        text: text.trim(),
        attachments: attachments.length > 0 ? attachments : undefined,
      })
      sentRef.current = true
      for (const item of files) URL.revokeObjectURL(item.preview)
      setFiles([])
      setText('')
      sentRef.current = false
      toast.success('Update sent')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "We couldn't send your update.")
    } finally {
      setSending(false)
    }
  }

  return (
    <section aria-labelledby={`${baseId}-heading`} className="flex flex-col gap-3">
      <h3 id={`${baseId}-heading`} className="text-sm font-semibold text-muted-foreground">
        Send an update
      </h3>
      <div className="rounded-xl border bg-card p-4" onPaste={handlePaste}>
        <Label htmlFor={`${baseId}-text`} className="sr-only">
          Update message
        </Label>
        <Textarea
          id={`${baseId}-text`}
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={4}
          maxLength={4000}
          placeholder="Add more detail, or reply with what happened next…"
          disabled={sending}
        />

        {files.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2">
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

        <div className="mt-3 flex items-center justify-between gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            disabled={sending || files.length >= MAX_ATTACHMENTS}
            onClick={() => fileInputRef.current?.click()}
          >
            <ImagePlus className="size-3.5" aria-hidden="true" />
            Add images
          </Button>
          <Button type="button" onClick={handleSend} disabled={!canSend} className="gap-1.5">
            {sending ? <Spinner className="size-4" /> : <Send className="size-4" />}
            Send update
          </Button>
        </div>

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
        <p className="mt-2 text-xs text-muted-foreground">
          Paste or choose up to {MAX_ATTACHMENTS} images, 5 MB each.
        </p>
      </div>
    </section>
  )
}
