import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, BookOpen, ExternalLink, FileText, Globe, PencilLine } from 'lucide-react'
import { PdfThumbnail } from '@/components/pdf-thumbnail'
import { ReceiptResultCards } from './receipt-result-card'
import { ReceiptResultTable } from './receipt-result-table'
import { CsvExportCard } from './csv-export-card'
import { DeleteConfirmCard } from './delete-confirm-card'
import { SignalDraftCard } from './signal-draft-card'
import { MonitorCard, MonitorCardList } from './monitor-card'
import { SupportTicketCard } from './support-ticket-card'
import { TicketEditCard } from './ticket-edit-card'
import { TicketCloseCard } from './ticket-close-card'
import { TicketScreenshotsAdded } from './ticket-screenshots-added'
import { AssistantToolStatus, type ToolStep } from './assistant-tool-status'
import { formatAmount, type AssistantReceipt } from './receipt-utils'
import type { AssistantChatMessage, AssistantToolInvocation } from '@/lib/assistant/types'
import type { MonitorIntent } from '@/lib/monitors/parse-schema'
import type { MonitorConfig, MonitorRow } from '@/lib/monitors/types'
import { revalidateMonitors } from '@/lib/monitors/use-monitors'
import { useAssistantContext } from '@/lib/assistant/assistant-provider'
import type { TicketAttachment, TicketDraft, TicketStatus } from '@/lib/support/schema'

const WRITE_TOOLS = new Set([
  'createManualEntry',
  'createMileageEntry',
  'createReceiptFromAttachment',
  'attachFileToReceipt',
  'updateReceipt',
  'updateReceiptLineItems',
  'assignCategory',
  'assignGroup',
  'createGroup',
  'confirmDeleteReceipt',
])

const DONE_LABELS: Record<string, string> = {
  searchReceipts: 'Searched your receipts',
  getReceiptDetails: 'Read receipt details',
  summarizeSpend: 'Calculated totals',
  exportTransactionsCsv: 'Built your CSV export',
  readReceiptFile: 'Read the original receipt',
  webSearch: 'Searched the web',
  getHelpArticle: 'Checked the help center',
  showReceipts: 'Prepared results',
  listGroups: 'Looked up your groups',
  createManualEntry: 'Created the entry',
  createMileageEntry: 'Created the mileage entry',
  createReceiptFromAttachment: 'Saved the receipt from your attachment',
  attachFileToReceipt: 'Attached the file to the entry',
  updateReceipt: 'Updated the receipt',
  updateReceiptLineItems: 'Updated line items',
  assignCategory: 'Applied tags',
  assignGroup: 'Assigned the group',
  createGroup: 'Created the group',
  proposeDeleteReceipt: 'Drafted the deletion',
  confirmDeleteReceipt: 'Deleted the receipt',
  listMonitors: 'Checked your alerts and monitors',
  pauseOrResumeMonitor: 'Updated the signal',
  proposeBudgetSignal: 'Drafted the budget signal',
  proposeDateReminder: 'Drafted the reminder',
  proposeSignalEdit: 'Drafted your changes',
  proposeDeleteSignal: 'Drafted the deletion',
  getAccountDiagnostics: 'Checked your account',
  listRecentFailures: 'Checked recent failures',
  proposeSupportTicket: 'Drafted a ticket',
  listMyTickets: 'Listed your tickets',
  proposeTicketEdit: 'Drafted ticket changes',
  proposeTicketClose: 'Drafted closing the ticket',
  addScreenshotsToTicket: 'Added screenshots to the ticket',
}

interface ShowReceiptsOutput {
  layout: 'cards' | 'table'
  title: string | null
  total: number
  receipts: AssistantReceipt[]
}

interface SummarizeSpendOutput {
  total: number
  receiptCount: number
  average: number
  byVendor?: { name: string; total: number; count: number }[]
  byTag?: { name: string; total: number; count: number }[]
  title?: string | null
  /** Present on newer spend totals; older messages predate this field. */
  display?: AssistantReceipt[]
}

interface ExportCsvOutput {
  success: boolean
  filename: string
  rowCount: number
  truncated: boolean
  totalAcrossAllMatches: number
  csv: string
}

interface WebSearchOutput {
  success: boolean
  sources?: { title: string; url: string }[]
}

interface WriteToolOutput {
  success?: boolean
  message?: string
  error?: string
}

const chatLinkClass =
  'font-medium text-foreground underline decoration-muted-foreground/40 underline-offset-4 transition-colors hover:decoration-foreground'

/** In-app link inside an assistant reply. On mobile the chat is a fullscreen
 * overlay, so it collapses on tap to reveal the page that was opened. */
function ChatLink({ href, children }: { href: string; children: ReactNode }) {
  const { assistant } = useAssistantContext()
  return (
    <Link
      to={href}
      className={chatLinkClass}
      onClick={() => {
        if (!window.matchMedia('(min-width: 768px)').matches && assistant.open) {
          assistant.changeOpen(false)
        }
      }}
    >
      {children}
    </Link>
  )
}

/** Minimal inline formatting: [links](/path), **bold**, *italic*, and `code`. */
function formatInline(text: string, keyPrefix: string): ReactNode[] {
  // Bold must be matched before italic so "**x**" isn't consumed as two italics.
  return text.split(/(\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`\n]+`)/g).map((chunk, index) => {
    const key = `${keyPrefix}-${index}`

    const link = chunk.match(/^\[([^\]]+)\]\(([^)]+)\)$/)
    if (link) {
      const [, label, href] = link
      if (href.startsWith('/') && !href.startsWith('//')) {
        return (
          <ChatLink key={key} href={href}>
            {label}
          </ChatLink>
        )
      }
      if (href.startsWith('https://')) {
        return (
          <a key={key} href={href} target="_blank" rel="noopener noreferrer" className={chatLinkClass}>
            {label}
          </a>
        )
      }
      return <span key={key}>{label}</span>
    }

    if (chunk.startsWith('**') && chunk.endsWith('**') && chunk.length > 4) {
      return (
        <strong key={key} className="font-semibold text-foreground">
          {chunk.slice(2, -2)}
        </strong>
      )
    }
    if (chunk.startsWith('*') && chunk.endsWith('*') && chunk.length > 2) {
      return <em key={key}>{chunk.slice(1, -1)}</em>
    }
    if (chunk.startsWith('`') && chunk.endsWith('`') && chunk.length > 2) {
      return (
        <code key={key} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">
          {chunk.slice(1, -1)}
        </code>
      )
    }
    return <span key={key}>{chunk}</span>
  })
}

function AssistantText({ text, id }: { text: string; id: string }) {
  const blocks = text.split(/\n{2,}/).filter((block) => block.trim().length > 0)

  return (
    <div className="flex min-w-0 flex-col gap-2 break-words text-sm leading-relaxed text-foreground">
      {blocks.map((block, blockIndex) => {
        const lines = block.split('\n').filter((line) => line.trim().length > 0)
        const bulletPattern = /^\s*(-|•|\*(?!\S)|\d+[.)])\s+/
        const isList = lines.length > 1 && lines.every((line) => bulletPattern.test(line))

        if (isList) {
          return (
            <ul key={`${id}-b${blockIndex}`} className="flex flex-col gap-1 pl-4">
              {lines.map((line, lineIndex) => (
                <li key={`${id}-b${blockIndex}-l${lineIndex}`} className="list-disc">
                  {formatInline(line.replace(bulletPattern, ''), `${id}-b${blockIndex}-l${lineIndex}`)}
                </li>
              ))}
            </ul>
          )
        }

        return (
          <p key={`${id}-b${blockIndex}`} className="text-pretty">
            {formatInline(block.replace(/\n/g, ' '), `${id}-b${blockIndex}`)}
          </p>
        )
      })}
    </div>
  )
}

function SpendSummary({ output }: { output: SummarizeSpendOutput }) {
  const breakdown = (output.byVendor ?? []).slice(0, 4)

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3">
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
        <div className="flex flex-col">
          <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Total</span>
          <span className="text-xl font-semibold tabular-nums text-foreground">{formatAmount(output.total)}</span>
        </div>
        <div className="flex flex-col">
          <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Receipts</span>
          <span className="text-sm font-medium tabular-nums text-foreground">{output.receiptCount}</span>
        </div>
        <div className="flex flex-col">
          <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Average</span>
          <span className="text-sm font-medium tabular-nums text-foreground">{formatAmount(output.average)}</span>
        </div>
      </div>
      {breakdown.length > 0 && (
        <div className="flex flex-col gap-1 border-t border-border pt-2">
          {breakdown.map((row) => (
            <div key={row.name} className="flex items-center justify-between gap-3 text-xs">
              <span className="truncate text-muted-foreground">{row.name}</span>
              <span className="shrink-0 tabular-nums text-foreground">{formatAmount(row.total)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function WebSources({ sources }: { sources: { title: string; url: string }[] }) {
  if (sources.length === 0) return null
  return (
    <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-card p-3">
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Globe className="size-3.5" />
        <span>From the web</span>
      </div>
      {sources.slice(0, 5).map((source) => (
        <a
          key={source.url}
          href={source.url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          <ExternalLink className="size-3 shrink-0" />
          <span className="truncate">{source.title}</span>
        </a>
      ))}
    </div>
  )
}

function WriteResult({ output }: { output: WriteToolOutput }) {
  const failed = output.success === false
  return (
    <div
      className={`flex w-fit items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${
        failed ? 'border-destructive/40 text-destructive' : 'border-border bg-muted text-muted-foreground'
      }`}
    >
      <PencilLine className="size-3" />
      <span>{failed ? output.error || 'Change failed' : output.message || 'Saved'}</span>
    </div>
  )
}

type HelpArticleOutput = {
  success?: boolean
  slug?: string
  title?: string
  summary?: string
  url?: string
}

function HelpSource({ output }: { output: HelpArticleOutput }) {
  const { assistant } = useAssistantContext()
  const { pageContext } = assistant
  if (!output.success || !output.url || !output.title) return null
  if (pageContext.type === 'help' && pageContext.slug === output.slug) return null

  return (
    <Link
      to={output.url}
      onClick={() => {
        if (!window.matchMedia('(min-width: 768px)').matches && assistant.open) {
          assistant.changeOpen(false)
        }
      }}
      className="group flex items-center gap-3 rounded-xl border border-border bg-card p-3 transition-colors hover:bg-muted/50"
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground">
        <BookOpen className="size-4" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[11px] uppercase tracking-wide text-muted-foreground">Help center</span>
        <span className="block truncate text-sm font-medium text-foreground">{output.title}</span>
      </span>
      <ArrowUpRight
        className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground"
        aria-hidden="true"
      />
    </Link>
  )
}

function renderToolOutput(
  invocation: AssistantToolInvocation,
  key: string,
  options: {
    hideExistingSignals?: boolean
    onResolve?: (resolution: Record<string, unknown>) => void
  } = {},
): ReactNode {
  const { toolName, output, resolution } = invocation
  if (output == null) return null

  // showReceipts / summarizeSpend are handled by the caller so only the last
  // settled results tool is shown.

  if (toolName === 'exportTransactionsCsv') {
    const data = output as ExportCsvOutput
    if (!data.success || !data.csv) return null
    return (
      <CsvExportCard
        key={key}
        filename={data.filename}
        rowCount={data.rowCount}
        truncated={data.truncated}
        totalAcrossAllMatches={data.totalAcrossAllMatches}
        csv={data.csv}
      />
    )
  }

  if (toolName === 'webSearch') {
    const data = output as WebSearchOutput
    if (data.success && data.sources?.length) {
      return <WebSources key={key} sources={data.sources} />
    }
    return null
  }

  if (toolName === 'proposeDeleteReceipt') {
    const data = output as { success: boolean; error?: string; receipt?: AssistantReceipt }
    if (data.success && data.receipt) {
      return (
        <DeleteConfirmCard
          key={key}
          receipt={data.receipt}
          resolution={resolution}
          onResolve={options.onResolve}
        />
      )
    }
    return (
      <WriteResult
        key={key}
        output={{ success: false, error: data.error || "Couldn't find that receipt" }}
      />
    )
  }

  if (
    toolName === 'proposeBudgetSignal' ||
    toolName === 'proposeDateReminder' ||
    toolName === 'proposeSignalEdit'
  ) {
    const data = output as {
      success: boolean
      error?: string
      mode?: 'create' | 'edit'
      draft?: MonitorIntent
      monitorId?: string
      existingConfig?: MonitorConfig
    }
    if (data.success && data.draft) {
      return (
        <SignalDraftCard
          key={key}
          draft={data.draft}
          mode={data.mode === 'edit' ? 'edit' : 'create'}
          monitorId={data.monitorId}
          existingConfig={data.existingConfig}
          onSaved={() => revalidateMonitors()}
          resolution={resolution}
          onResolve={options.onResolve}
        />
      )
    }
    return (
      <WriteResult
        key={key}
        output={{ success: false, error: data.error || "Couldn't draft that signal" }}
      />
    )
  }

  if (toolName === 'proposeDeleteSignal') {
    const data = output as { success: boolean; error?: string; monitor?: MonitorRow }
    if (data.success && data.monitor) {
      return (
        <DeleteConfirmCard
          key={key}
          monitor={data.monitor}
          resolution={resolution}
          onResolve={options.onResolve}
        />
      )
    }
    return (
      <WriteResult
        key={key}
        output={{ success: false, error: data.error || "Couldn't find that signal" }}
      />
    )
  }

  if (toolName === 'showMonitor') {
    const data = output as { success: boolean; monitor?: MonitorRow }
    if (data.success && data.monitor) {
      return <MonitorCard key={key} monitor={data.monitor} />
    }
    return null
  }

  if (toolName === 'listMonitors') {
    const data = output as { success: boolean; monitors?: MonitorRow[] }
    // When the assistant is drafting a new signal, a listMonitors lookup is only
    // a duplicate check; showing the user's existing signals would be noise.
    if (options.hideExistingSignals) return null
    if (data.success && Array.isArray(data.monitors)) {
      return <MonitorCardList key={key} monitors={data.monitors as MonitorRow[]} />
    }
    return null
  }

  if (toolName === 'proposeSupportTicket') {
    const data = output as { success: boolean; draft?: TicketDraft; error?: string }
    if (data.success && data.draft) {
      return (
        <SupportTicketCard
          key={key}
          draft={data.draft}
          resolution={resolution}
          onResolve={options.onResolve}
        />
      )
    }
    return (
      <WriteResult
        key={key}
        output={{ success: false, error: data.error || "Couldn't draft that ticket" }}
      />
    )
  }

  if (toolName === 'proposeTicketEdit') {
    const data = output as {
      success: boolean
      error?: string
      ticket?: { id: string; number: number; attachments?: TicketAttachment[] }
      draft?: TicketDraft
    }
    if (data.success && data.ticket && data.draft) {
      return (
        <TicketEditCard
          key={key}
          ticket={data.ticket}
          draft={data.draft}
          resolution={resolution}
          onResolve={options.onResolve}
        />
      )
    }
    return (
      <WriteResult
        key={key}
        output={{ success: false, error: data.error || "Couldn't draft those changes" }}
      />
    )
  }

  if (toolName === 'proposeTicketClose') {
    const data = output as {
      success: boolean
      error?: string
      ticket?: { id: string; number: number; subject: string; status: TicketStatus }
    }
    if (data.success && data.ticket) {
      return (
        <TicketCloseCard
          key={key}
          ticket={data.ticket}
          resolution={resolution}
          onResolve={options.onResolve}
        />
      )
    }
    return (
      <WriteResult
        key={key}
        output={{ success: false, error: data.error || "Couldn't find that ticket" }}
      />
    )
  }

  if (toolName === 'addScreenshotsToTicket') {
    const data = output as {
      success: boolean
      error?: string
      ticket?: { id: string; number: number }
      added?: number
      total?: number
    }
    if (data.success && data.ticket && data.added != null && data.total != null) {
      return (
        <TicketScreenshotsAdded
          key={key}
          ticket={data.ticket}
          added={data.added}
          total={data.total}
        />
      )
    }
    return (
      <WriteResult
        key={key}
        output={{ success: false, error: data.error || "Couldn't attach those screenshots" }}
      />
    )
  }

  if (WRITE_TOOLS.has(toolName) || toolName === 'pauseOrResumeMonitor') {
    return <WriteResult key={key} output={output as WriteToolOutput} />
  }

  return null
}

export function AssistantMessage({ message }: { message: AssistantChatMessage }) {
  const { assistant } = useAssistantContext()
  if (message.role === 'user') {
    const attachments = message.attachments ?? []
    return (
      <div className="flex flex-col items-end gap-1.5">
        {attachments.length > 0 && (
          <div className="flex max-w-[85%] flex-wrap justify-end gap-2">
            {attachments.map((attachment, index) => (
              <div
                key={attachment.id || `${attachment.filename || 'file'}-${index}`}
                className="flex w-24 flex-col gap-1 overflow-hidden rounded-lg border border-border"
              >
                {attachment.mediaType?.startsWith('image/') && attachment.url ? (
                  <img
                    src={attachment.url}
                    alt={attachment.filename || attachment.name || 'Attachment'}
                    className="h-20 w-full object-cover"
                  />
                ) : attachment.mediaType === 'application/pdf' && attachment.url ? (
                  <PdfThumbnail url={attachment.url} className="h-20 w-full" iconClassName="size-5" />
                ) : (
                  <div className="flex h-20 w-full items-center justify-center bg-muted">
                    <FileText className="size-5 text-muted-foreground" />
                  </div>
                )}
                <span className="truncate px-1 pb-1 text-[10px] text-muted-foreground">
                  {attachment.filename || attachment.name || 'Attachment'}
                </span>
              </div>
            ))}
          </div>
        )}
        {message.content?.trim() ? (
          <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-muted px-3.5 py-2 text-sm leading-relaxed text-foreground">
            {message.content}
          </div>
        ) : null}
      </div>
    )
  }

  // showMonitor is a display-only card used by alert chat openings - skip
  // the "Done" status chip so the opening message reads as a notification.
  const statusInvocations = (message.toolInvocations ?? []).filter(
    (invocation) => invocation.toolName !== 'showMonitor',
  )
  const steps: ToolStep[] = statusInvocations.map((invocation, index) => ({
    id: invocation.toolCallId || `${message.id}-tool-${index}`,
    label: DONE_LABELS[invocation.toolName] || 'Done',
    done: true,
  }))

  // showReceipts / summarizeSpend tables: only the last settled call is shown
  // (matches v0 - exploratory or superseded searches stay off the canvas).
  const earlyRendered: ReactNode[] = []
  const helpSources: ReactNode[] = []
  const seenHelpSlugs = new Set<string>()
  let finalResult: ReactNode[] | null = null
  // When the assistant is drafting a new signal, a listMonitors lookup is only
  // a duplicate check; showing the user's existing signals would be noise.
  const isDraftingNewSignal = (message.toolInvocations ?? []).some(
    (invocation) =>
      invocation.toolName === 'proposeBudgetSignal' || invocation.toolName === 'proposeDateReminder',
  )

  for (const [index, invocation] of (message.toolInvocations ?? []).entries()) {
    const key = `${message.id}-out-${index}`
    const { toolName, output } = invocation
    if (output == null) continue

    if (toolName === 'getHelpArticle') {
      const data = output as HelpArticleOutput
      const slug = data.slug ?? data.url
      if (data.success && slug && !seenHelpSlugs.has(slug)) {
        seenHelpSlugs.add(slug)
        helpSources.push(<HelpSource key={`${message.id}-help-${index}`} output={data} />)
      }
      continue
    }

    if (toolName === 'showReceipts') {
      const data = output as ShowReceiptsOutput
      if (!Array.isArray(data.receipts) || data.receipts.length === 0) continue
      finalResult = [
        data.layout === 'table' ? (
          <ReceiptResultTable key={key} receipts={data.receipts} title={data.title} total={data.total} />
        ) : (
          <ReceiptResultCards key={key} receipts={data.receipts} title={data.title} />
        ),
      ]
      continue
    }

    if (toolName === 'summarizeSpend') {
      const data = output as SummarizeSpendOutput
      const nodes: ReactNode[] = [<SpendSummary key={`${key}-summary`} output={data} />]
      if (Array.isArray(data.display) && data.display.length > 0) {
        nodes.push(
          <ReceiptResultTable
            key={`${key}-table`}
            receipts={data.display}
            title={data.title ?? null}
            total={data.total}
          />,
        )
      }
      finalResult = nodes
      continue
    }

    const node = renderToolOutput(invocation, key, {
      hideExistingSignals: isDraftingNewSignal,
      onResolve: (res) => assistant.resolveToolInvocation(message.id, index, res),
    })
    if (node) earlyRendered.push(node)
  }

  return (
    <div className="flex flex-col gap-3">
      <AssistantToolStatus steps={steps} />
      {message.content.trim() ? (
        <AssistantText id={message.id} text={message.content} />
      ) : null}
      {helpSources}
      {earlyRendered}
      {finalResult}
    </div>
  )
}
