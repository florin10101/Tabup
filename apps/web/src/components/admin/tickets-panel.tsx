import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, ImageOff, LifeBuoy, Lock, MessageSquarePlus, RefreshCw, StickyNote, X } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { auth } from '@/lib/firebase'
import {
  STATUS_LABELS,
  TICKET_STATUSES,
  TICKET_URGENCIES,
  URGENCY_LABELS,
  type TicketStatus,
  type TicketUrgency,
} from '@/lib/support/schema'

interface TicketComment {
  id: string | null
  text: string
  author_uid: string | null
  author_email: string | null
  author_role?: 'user' | 'admin'
  attachments?: Array<{ pathname: string; filename: string; contentType?: string; size?: number }>
  created_at: string | null
}

interface InternalNote {
  id: string | null
  text: string
  author_uid: string | null
  author_email: string | null
  created_at: string | null
}

interface AdminTicket {
  id: string
  number: number
  subject: string
  summary: string
  category: string
  categoryLabel: string
  urgency: string
  urgencyLabel?: string
  status: TicketStatus
  statusLabel: string
  contact_email: string | null
  user_id: string
  email_sent: boolean
  attachments?: Array<{ pathname: string; filename: string; contentType?: string; size?: number }>
  attachment_count: number
  transcript?: Array<{ role: 'user' | 'assistant'; text: string }> | null
  diagnostics?: Record<string, unknown> | null
  client_context?: Record<string, unknown> | null
  comments?: TicketComment[]
  internal_notes?: InternalNote[]
  chat_session_id?: string | null
  created_at: string | null
  updated_at: string | null
}

async function adminAuthHeaders(includeJson = true): Promise<Record<string, string>> {
  const user = auth.currentUser
  if (!user) throw new Error('Your administrator session has ended. Please sign in again.')
  const token = await user.getIdToken()
  return {
    Authorization: `Bearer ${token}`,
    ...(includeJson ? { 'Content-Type': 'application/json' } : {}),
  }
}

async function adminRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...(await adminAuthHeaders(Boolean(options.body))),
    ...(options.headers as Record<string, string> | undefined),
  }
  const response = await fetch(path, { ...options, headers })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(body.error || 'Unable to load administrator data.')
  return body as T
}

async function fetchAdminAttachmentBlob(pathname: string): Promise<Blob> {
  const headers = await adminAuthHeaders(false)
  const response = await fetch(
    `/api/admin/support-attachments?pathname=${encodeURIComponent(pathname)}`,
    { headers },
  )
  if (!response.ok) throw new Error('Failed to load screenshot')
  return response.blob()
}

function AdminAttachmentThumb({
  attachment,
}: {
  attachment: { pathname: string; filename: string }
}) {
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let revoked: string | null = null
    let cancelled = false
    setUrl(null)
    setFailed(false)
    fetchAdminAttachmentBlob(attachment.pathname)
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
  }, [attachment.pathname])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open])

  if (failed) {
    return (
      <div className="flex size-24 flex-col items-center justify-center gap-1 rounded-lg border bg-muted text-muted-foreground">
        <ImageOff className="size-4" aria-hidden="true" />
        <span className="text-xs">Unavailable</span>
      </div>
    )
  }

  if (!url) return <Skeleton className="size-24 rounded-lg" />

  return (
    <>
      <button
        type="button"
        aria-label={`View ${attachment.filename}`}
        onClick={() => setOpen(true)}
        className="size-24 overflow-hidden rounded-lg border bg-muted outline-none transition-opacity hover:opacity-90 focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <img src={url} alt={attachment.filename} className="size-full object-cover" />
      </button>
      {open
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label={attachment.filename}
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
              onClick={() => setOpen(false)}
            >
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="absolute right-3 top-3 text-white hover:bg-white/10 hover:text-white"
                onClick={() => setOpen(false)}
                aria-label="Close"
              >
                <X className="size-5" />
              </Button>
              <img
                src={url}
                alt={attachment.filename}
                className="max-h-[90dvh] max-w-full object-contain"
                onClick={(event) => event.stopPropagation()}
              />
            </div>,
            document.body,
          )
        : null}
    </>
  )
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function statusBadgeVariant(status: TicketStatus): 'default' | 'secondary' | 'outline' {
  if (status === 'new') return 'default'
  if (status === 'in_progress') return 'secondary'
  return 'outline'
}

function Field({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0 border-b border-border/70 py-2.5 sm:border-b-0 sm:border-r sm:px-3 sm:py-2 last:sm:border-r-0">
      <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words text-sm text-foreground">{value || '—'}</dd>
    </div>
  )
}

export function TicketDetailView({ ticketId }: { ticketId: string }) {
  const navigate = useNavigate()
  const [ticket, setTicket] = useState<AdminTicket | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [comment, setComment] = useState('')
  const [internalNote, setInternalNote] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [isSavingNote, setIsSavingNote] = useState(false)
  const [isUpdatingFields, setIsUpdatingFields] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [noteError, setNoteError] = useState<string | null>(null)
  const [fieldError, setFieldError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setIsLoading(true)
    setError(null)
    setSaveError(null)
    setNoteError(null)
    setFieldError(null)
    setComment('')
    setInternalNote('')
    adminRequest<{ ticket: AdminTicket }>(`/api/admin/tickets/${encodeURIComponent(ticketId)}`)
      .then((data) => {
        if (!cancelled) setTicket(data.ticket)
      })
      .catch((loadError) => {
        if (!cancelled) {
          setTicket(null)
          setError(loadError instanceof Error ? loadError.message : 'Failed to load ticket.')
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [ticketId])

  const updateTicketFields = async (patch: { status?: TicketStatus; urgency?: TicketUrgency }) => {
    if (!ticket || isUpdatingFields) return
    setIsUpdatingFields(true)
    setFieldError(null)
    try {
      const data = await adminRequest<{ ticket: AdminTicket }>(
        `/api/admin/tickets/${encodeURIComponent(ticketId)}`,
        { method: 'PATCH', body: JSON.stringify(patch) },
      )
      setTicket(data.ticket)
    } catch (updateError) {
      setFieldError(updateError instanceof Error ? updateError.message : 'Failed to update ticket.')
    } finally {
      setIsUpdatingFields(false)
    }
  }

  const submitComment = async () => {
    if (!comment.trim() || isSaving) return
    setIsSaving(true)
    setSaveError(null)
    try {
      const data = await adminRequest<{ ticket: AdminTicket }>(
        `/api/admin/tickets/${encodeURIComponent(ticketId)}/comments`,
        { method: 'POST', body: JSON.stringify({ text: comment.trim() }) },
      )
      setTicket(data.ticket)
      setComment('')
    } catch (submitError) {
      setSaveError(submitError instanceof Error ? submitError.message : 'Failed to add comment.')
    } finally {
      setIsSaving(false)
    }
  }

  const submitInternalNote = async () => {
    if (!internalNote.trim() || isSavingNote) return
    setIsSavingNote(true)
    setNoteError(null)
    try {
      const data = await adminRequest<{ ticket: AdminTicket }>(
        `/api/admin/tickets/${encodeURIComponent(ticketId)}/internal-notes`,
        { method: 'POST', body: JSON.stringify({ text: internalNote.trim() }) },
      )
      setTicket(data.ticket)
      setInternalNote('')
    } catch (submitError) {
      setNoteError(submitError instanceof Error ? submitError.message : 'Failed to add internal note.')
    } finally {
      setIsSavingNote(false)
    }
  }

  const comments = ticket?.comments ?? []
  const internalNotes = ticket?.internal_notes ?? []

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <Button
        variant="ghost"
        className="mb-5 -ml-2"
        onClick={() => navigate('/admin/tickets')}
      >
        <ArrowLeft className="size-4" /> Back to tickets
      </Button>

      {isLoading ? (
        <div className="flex min-h-64 items-center justify-center">
          <Spinner className="size-7" />
        </div>
      ) : error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : ticket ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-semibold">
                  INC{String(ticket.number).padStart(7, '0')}
                </h1>
                <Badge variant={statusBadgeVariant(ticket.status)}>{ticket.statusLabel}</Badge>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">{ticket.subject}</p>
            </div>
          </div>

          {fieldError && (
            <Alert variant="destructive">
              <AlertDescription>{fieldError}</AlertDescription>
            </Alert>
          )}

          <section className="rounded-lg border bg-muted/20">
            <div className="border-b px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Ticket form
            </div>
            <dl className="grid gap-0 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Number" value={`INC${String(ticket.number).padStart(7, '0')}`} />
              <div className="min-w-0 border-b border-border/70 py-2.5 sm:border-b-0 sm:border-r sm:px-3 sm:py-2">
                <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Status
                </dt>
                <dd className="mt-1.5">
                  <Select
                    value={ticket.status}
                    onValueChange={(value) => updateTicketFields({ status: value as TicketStatus })}
                    disabled={isUpdatingFields}
                  >
                    <SelectTrigger className="h-9 w-full bg-background" aria-label="Ticket status">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TICKET_STATUSES.map((value) => (
                        <SelectItem key={value} value={value}>
                          {STATUS_LABELS[value]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </dd>
              </div>
              <Field label="Topic" value={ticket.categoryLabel} />
              <div className="min-w-0 border-b border-border/70 py-2.5 sm:border-b-0 sm:border-r sm:px-3 sm:py-2">
                <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Urgency
                </dt>
                <dd className="mt-1.5">
                  <Select
                    value={ticket.urgency}
                    onValueChange={(value) =>
                      updateTicketFields({ urgency: value as TicketUrgency })
                    }
                    disabled={isUpdatingFields}
                  >
                    <SelectTrigger className="h-9 w-full bg-background" aria-label="Ticket urgency">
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
                </dd>
              </div>
              <Field label="Caller email" value={ticket.contact_email} />
              <Field label="User ID" value={<span className="font-mono text-xs">{ticket.user_id}</span>} />
              <Field label="Created" value={formatDateTime(ticket.created_at)} />
              <Field label="Updated" value={formatDateTime(ticket.updated_at)} />
              <Field label="Email sent" value={ticket.email_sent ? 'Yes' : 'No'} />
              <Field
                label="Screenshots"
                value={
                  ticket.attachment_count > 0 ? `${ticket.attachment_count} attached` : 'None'
                }
              />
              <Field
                label="Chat session"
                value={
                  ticket.chat_session_id ? (
                    <span className="font-mono text-xs">{ticket.chat_session_id}</span>
                  ) : (
                    '—'
                  )
                }
              />
            </dl>
          </section>

          <section className="rounded-lg border">
            <div className="border-b bg-muted/20 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Short description
            </div>
            <div className="px-3 py-3 text-sm font-medium">{ticket.subject}</div>
          </section>

          <section className="rounded-lg border">
            <div className="border-b bg-muted/20 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Description
            </div>
            <div className="whitespace-pre-wrap px-3 py-3 text-sm leading-relaxed">{ticket.summary}</div>
          </section>

          {ticket.attachments && ticket.attachments.length > 0 ? (
            <section className="rounded-lg border">
              <div className="border-b bg-muted/20 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Attachments
              </div>
              <ul className="flex flex-wrap gap-2 px-3 py-3">
                {ticket.attachments.map((attachment) => (
                  <li key={attachment.pathname}>
                    <AdminAttachmentThumb attachment={attachment} />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {ticket.transcript && ticket.transcript.length > 0 ? (
            <section className="rounded-lg border">
              <div className="border-b bg-muted/20 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Conversation
              </div>
              <div className="max-h-64 space-y-2 overflow-y-auto px-3 py-3">
                {ticket.transcript.map((message, index) => (
                  <div
                    key={`${message.role}-${index}`}
                    className="rounded-md border bg-muted/30 px-3 py-2"
                  >
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {message.role === 'user' ? 'Customer' : 'Assistant'}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-sm">{message.text}</p>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <div className="grid items-start gap-5 lg:grid-cols-2">
            <section className="rounded-lg border">
              <div className="border-b bg-muted/20 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Work notes / comments
              </div>
              <div className="space-y-3 px-3 py-3">
                <p className="text-xs text-muted-foreground">
                  Customers see these comments, including by email.
                </p>
                {comments.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No comments yet.</p>
                ) : (
                  <ul className="max-h-80 space-y-2 overflow-y-auto">
                    {comments.map((entry) => (
                      <li
                        key={entry.id || `${entry.created_at}-${entry.text.slice(0, 12)}`}
                        className="rounded-md border bg-card px-3 py-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                          <span>
                            {entry.author_role === 'user'
                              ? `Customer${entry.author_email ? ` (${entry.author_email})` : ''}`
                              : entry.author_email || 'Admin'}
                          </span>
                          <span>{formatDateTime(entry.created_at)}</span>
                        </div>
                        {entry.text.trim() ? (
                          <p className="mt-1 whitespace-pre-wrap text-sm">{entry.text}</p>
                        ) : null}
                        {entry.attachments && entry.attachments.length > 0 ? (
                          <ul className="mt-2 flex flex-wrap gap-2">
                            {entry.attachments.map((attachment) => (
                              <li key={attachment.pathname}>
                                <AdminAttachmentThumb attachment={attachment} />
                              </li>
                            ))}
                          </ul>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}

                <div className="space-y-2 border-t pt-3">
                  <label htmlFor="admin-ticket-comment" className="text-sm font-medium">
                    Add comment
                  </label>
                  <Textarea
                    id="admin-ticket-comment"
                    value={comment}
                    onChange={(event) => setComment(event.target.value)}
                    rows={4}
                    maxLength={4000}
                    placeholder="Write a comment the customer will see…"
                    disabled={isSaving}
                  />
                  {saveError && (
                    <Alert variant="destructive">
                      <AlertDescription>{saveError}</AlertDescription>
                    </Alert>
                  )}
                  <div className="flex items-center justify-end gap-2">
                    <Button
                      type="button"
                      onClick={submitComment}
                      disabled={isSaving || !comment.trim()}
                    >
                      {isSaving ? (
                        <Spinner className="size-4" />
                      ) : (
                        <>
                          <MessageSquarePlus className="size-4" />
                          Post comment
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              </div>
            </section>

            <section className="rounded-lg border" aria-labelledby="internal-notes-heading">
              <div className="flex items-center justify-between gap-2 border-b bg-muted/40 px-3 py-2">
                <h2
                  id="internal-notes-heading"
                  className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                >
                  Internal notes
                </h2>
                <Lock className="size-3.5 text-muted-foreground" aria-hidden="true" />
              </div>
              <div className="space-y-3 px-3 py-3">
                <p className="text-xs text-muted-foreground">
                  Administrators only. These notes are not shown to the customer and are not emailed.
                </p>
                {internalNotes.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No internal notes yet.</p>
                ) : (
                  <ul className="max-h-80 space-y-2 overflow-y-auto">
                    {internalNotes.map((entry) => (
                      <li
                        key={entry.id || `${entry.created_at}-${entry.text.slice(0, 12)}`}
                        className="rounded-md border bg-card px-3 py-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                          <span>{entry.author_email || 'Admin'}</span>
                          <span>{formatDateTime(entry.created_at)}</span>
                        </div>
                        <p className="mt-1 whitespace-pre-wrap text-sm">{entry.text}</p>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="space-y-2 border-t pt-3">
                  <label htmlFor="admin-ticket-internal-note" className="text-sm font-medium">
                    Add internal note
                  </label>
                  <Textarea
                    id="admin-ticket-internal-note"
                    value={internalNote}
                    onChange={(event) => setInternalNote(event.target.value)}
                    rows={4}
                    maxLength={4000}
                    placeholder="Only other admins can see this…"
                    disabled={isSavingNote}
                  />
                  {noteError && (
                    <Alert variant="destructive">
                      <AlertDescription>{noteError}</AlertDescription>
                    </Alert>
                  )}
                  <div className="flex items-center justify-end gap-2">
                    <Button
                      type="button"
                      onClick={submitInternalNote}
                      disabled={isSavingNote || !internalNote.trim()}
                    >
                      {isSavingNote ? (
                        <Spinner className="size-4" />
                      ) : (
                        <>
                          <StickyNote className="size-4" />
                          Save note
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              </div>
            </section>
          </div>
        </div>
      ) : null}
    </div>
  )
}

export function TicketsManager() {
  const navigate = useNavigate()
  const [tickets, setTickets] = useState<AdminTicket[]>([])
  const [status, setStatus] = useState<'all' | TicketStatus>('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  const queryString = useMemo(() => {
    const query = new URLSearchParams({ limit: '200' })
    if (status !== 'all') query.set('status', status)
    if (from) query.set('from', from)
    if (to) query.set('to', to)
    return query.toString()
  }, [status, from, to])

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      setIsLoading(true)
      setError(null)
      try {
        const data = await adminRequest<{ tickets: AdminTicket[] }>(`/api/admin/tickets?${queryString}`)
        if (!cancelled) setTickets(data.tickets)
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : 'Failed to load tickets.')
          setTickets([])
        }
      } finally {
        if (!cancelled) setIsLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [queryString, reloadKey])

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Support tickets</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            All tickets submitted through the assistant, newest first.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setReloadKey((value) => value + 1)}
          disabled={isLoading}
        >
          <RefreshCw className={isLoading ? 'animate-spin' : ''} /> Refresh
        </Button>
      </div>

      <Card className="mb-4 shadow-none">
        <CardContent className="flex flex-wrap items-end gap-3 p-4">
          <div className="flex min-w-40 flex-col gap-1.5">
            <label htmlFor="ticket-status" className="text-xs font-medium text-muted-foreground">
              Status
            </label>
            <Select
              value={status}
              onValueChange={(value) => setStatus(value as 'all' | TicketStatus)}
            >
              <SelectTrigger id="ticket-status" className="w-full min-w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                {(Object.keys(STATUS_LABELS) as TicketStatus[]).map((value) => (
                  <SelectItem key={value} value={value}>
                    {STATUS_LABELS[value]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex min-w-40 flex-col gap-1.5">
            <label htmlFor="ticket-from" className="text-xs font-medium text-muted-foreground">
              From date
            </label>
            <Input
              id="ticket-from"
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
              className="min-w-40"
            />
          </div>

          <div className="flex min-w-40 flex-col gap-1.5">
            <label htmlFor="ticket-to" className="text-xs font-medium text-muted-foreground">
              To date
            </label>
            <Input
              id="ticket-to"
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
              className="min-w-40"
            />
          </div>

          {(status !== 'all' || from || to) && (
            <Button
              variant="ghost"
              size="sm"
              className="h-9"
              onClick={() => {
                setStatus('all')
                setFrom('')
                setTo('')
              }}
            >
              Clear filters
            </Button>
          )}
        </CardContent>
      </Card>

      {error && (
        <Alert variant="destructive" className="mb-4">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <Card className="shadow-none">
        <CardContent className="p-0">
          {isLoading ? (
            <div className="flex min-h-64 items-center justify-center">
              <Spinner className="size-7" />
            </div>
          ) : tickets.length === 0 ? (
            <div className="flex min-h-64 flex-col items-center justify-center gap-2 text-muted-foreground">
              <LifeBuoy className="size-8" />
              <p>No tickets match these filters.</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-20 pl-5">#</TableHead>
                  <TableHead>Subject</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>Topic</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tickets.map((ticket) => (
                  <TableRow
                    key={ticket.id}
                    className="cursor-pointer"
                    tabIndex={0}
                    role="link"
                    aria-label={`Open ticket ${ticket.number}`}
                    onClick={() => navigate(`/admin/tickets/${encodeURIComponent(ticket.id)}`)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        navigate(`/admin/tickets/${encodeURIComponent(ticket.id)}`)
                      }
                    }}
                  >
                    <TableCell className="pl-5 font-medium tabular-nums">{ticket.number}</TableCell>
                    <TableCell>
                      <div className="max-w-xs">
                        <p className="truncate font-medium">{ticket.subject}</p>
                        <p className="truncate text-xs text-muted-foreground">{ticket.summary}</p>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="max-w-[12rem]">
                        <p className="truncate text-sm">{ticket.contact_email || '—'}</p>
                        {ticket.attachment_count > 0 && (
                          <p className="text-xs text-muted-foreground">
                            {ticket.attachment_count} screenshot
                            {ticket.attachment_count === 1 ? '' : 's'}
                          </p>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-sm">{ticket.categoryLabel}</TableCell>
                    <TableCell>
                      <Badge variant={statusBadgeVariant(ticket.status)}>{ticket.statusLabel}</Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                      {formatDateTime(ticket.created_at)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
