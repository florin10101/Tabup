
import { useState, useEffect, useRef, useCallback, useMemo, Suspense } from "react"
import { useNavigate, useSearchParams } from "react-router-dom";
import type { LineItem } from "@/lib/receipt-schema"
import useSWR from "swr"
import { format, startOfDay, endOfDay, startOfMonth, startOfYear } from "date-fns"
import { toast } from "sonner"
import { User, Upload, X, Loader2, Trash2, PenLine, Car, Copy, Maximize2, Camera, CheckCircle2, Mail, MessageSquare, CalendarDays, Settings2 } from "lucide-react"
import { ActivityFilterDialog } from "@/components/activity/activity-filter-dialog"
import {
  EMPTY_FILTERS,
  UNGROUPED,
  buildFilterOptions,
  countActiveFilters,
  receiptMatchesFilters,
  type ActivityFilters,
  type ActivitySort,
} from "@/lib/activity/filters"
import { CameraModal } from "@/components/camera-modal"
import { FloatingSearchBar } from "@/components/search/floating-search-bar"
import { matchesBasicSearch } from "@/lib/search/basic-search"
import { EmptyExpensesCards, EmptySignalsCards } from "@/components/home/home-empty-state"
import { ActivityListSkeleton, SignalsListSkeleton } from "@/components/home/home-list-skeleton"
import { InlineUploadQueue } from "@/components/inline-upload-queue"
import { MonitorItem, PendingMonitorItem } from "@/components/monitors/monitor-item"
import { ManualSignalEditor } from "@/components/monitors/manual-signal-editor"
import { usePendingSignals, useUpdatingSignalIds, type PendingSignal } from "@/lib/monitors/pending-signals"
import { ChatsToggleButton } from "@/components/chats-panel/chats-toggle-button"
import { useAssistantContext } from "@/lib/assistant/assistant-provider"
import { useMonitors, revalidateMonitors, deleteMonitorRequest } from "@/lib/monitors/use-monitors"
import { commitDeletedReceipt, isReceiptHidden, noteReceiptListFetch, removeReceiptFromLists, restoreReceiptInLists } from "@/lib/assistant/receipt-sync"
import { emitLimitReached, isLimitReachedPayload, subscribeManualEntryRequest } from "@/lib/billing/limit-events"
import { fetchScanLimitPayload } from "@/lib/billing/use-billing"
import type { MonitorRow } from "@/lib/monitors/types"
import { cn } from "@/lib/utils"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { ReceiptCardContent, receiptThumbnailKind, RECEIPT_CARD_CLASSES } from "@/components/receipt-card-content"
import { useIsMobile } from "@/hooks/use-mobile"
import { DateRangePickerDialog } from "@/components/ui/date-picker-dialog"
import { PillTabs } from "@/components/ui/pill-tabs"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { NativeSlot } from "@/components/native/native-slot"
import { Spinner } from "@/components/ui/spinner"
import { Badge } from "@/components/ui/badge"

import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog"



import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"

import { auth } from "@/lib/firebase";
import { updateEmail } from "firebase/auth";
import { useInactivityLogout } from "@/lib/use-inactivity-logout"
import type { ReceiptData } from "@/lib/receipt-schema"
import { ACCEPTED_FILE_TYPES, MAX_FILE_SIZE_MB, MAX_FILE_SIZE_BYTES } from "@/lib/receipt-schema"
import { PdfViewer } from "@/components/pdf-viewer"
import { PdfThumbnail } from "@/components/pdf-thumbnail"


// Parse ISO date string as local date to avoid timezone shift
function parseLocalDate(dateString: string): Date {
  const [year, month, day] = dateString.split('T')[0].split('-').map(Number)
  return new Date(year, month - 1, day)
}

function getReceiptSourceLabel(source: string | null | undefined): string {
  const labels: Record<string, string> = {
    'manual': 'Manual entry',
    'mileage': 'Mileage entry',
    'web-upload': 'Receipt upload',
    'email-upload': 'Email attachment',
    'email-entry': 'Email text',
    'sms-upload': 'SMS entry',
    // Friendly labels for any records created before source normalization.
    'mobile-upload': 'SMS entry',
    'mobile-entry': 'SMS entry',
  }
  if (!source) return 'Unknown'
  return labels[source] || source.replace(/-/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}



interface User {
  id: string
  email: string
}

interface UploadItem {
  id: string
  file: File
  status: "pending" | "converting" | "processing" | "saving" | "done" | "error" | "duplicate"
  preview?: string
  error?: string
  receiptId?: string // Track the created receipt ID for background processing
  abortController?: AbortController // Used to cancel the in-flight upload fetch
}

interface ReceiptRecord {
  id: string
  vendor_name: string | null
  total_amount: number | null
  tags: string[]
  confidence: string | null
  image_pathname: string | null
  thumbnail_url?: string | null
  notes: string | null
  receipt_date: string | null
  group_id: string | null
  group_name?: string | null
  created_at: string
  is_deleted?: boolean
  deleted_at?: string | null
  duplicate_status: string | null
  duplicate_of: string | null
  duplicate_confidence: string | null
  duplicate_score?: number | null
  duplicate_reason: string | null
  source?: string | null
  has_email_html?: boolean
  processing_status: 'pending' | 'processing' | 'completed' | 'failed' | null
  processing_error?: string | null
  line_items?: LineItem[] | null
  subtotal?: number | null
  tax_amount?: number | null
  tip_amount?: number | null
  description?: string | null
}

interface ReceiptGroup {
  id: string
  name: string
  color: string
}

declare global {
  interface Window {
    heic2any?: (options: {
      blob: Blob
      toType: string
      quality?: number
    }) => Promise<Blob | Blob[]>
  }
}

const getImageUrl = (pathname: string) => `/api/receipts/file?pathname=${encodeURIComponent(pathname)}`

const isTextOnlySmsReceipt = (receipt: Pick<ReceiptRecord, 'source' | 'image_pathname'>) => {
  const isSmsSource = ['sms-upload', 'mobile-upload', 'mobile-entry'].includes(receipt.source || '')
  return isSmsSource && (!receipt.image_pathname || receipt.image_pathname.startsWith('sms/'))
}

const isHtmlEmailReceipt = (receipt: Pick<ReceiptRecord, 'source' | 'image_pathname' | 'has_email_html'>) => {
  return receipt.source === 'email-entry' && (
    !receipt.image_pathname ||
    receipt.image_pathname.startsWith('email-receipts/') ||
    !!receipt.has_email_html
  )
}

// Check if file is a PDF
const isPdfFile = (pathname: string) => pathname?.toLowerCase().endsWith('.pdf')

function receiptListRefreshMs(rows: ReceiptRecord[] | undefined) {
  const busy = (rows ?? []).some(
    (receipt) => receipt.processing_status === 'pending' || receipt.processing_status === 'processing',
  )
  return busy ? 10000 : 60000
}

function ExpenseFileThumb({
  pathname,
  thumbnailUrl,
}: {
  pathname: string
  thumbnailUrl?: string | null
}) {
  const [previewFailed, setPreviewFailed] = useState(false)
  const fileUrl = getImageUrl(pathname)
  if (thumbnailUrl && !previewFailed) {
    return (
      <img
        src={thumbnailUrl}
        alt="Expense thumbnail"
        className="size-full object-cover"
        onError={() => setPreviewFailed(true)}
      />
    )
  }
  if (isPdfFile(pathname)) {
    return <PdfThumbnail url={fileUrl} className="size-full" iconClassName="size-6" />
  }
  return <img src={fileUrl} alt="Expense thumbnail" className="size-full object-cover" />
}

const RANGE_PRESETS = [
  { id: "MTD", label: "MTD" },
  { id: "YTD", label: "YTD" },
  { id: "ALL", label: "All" },
] as const

type RangePresetId = (typeof RANGE_PRESETS)[number]["id"]

type ActivityRange =
  | { preset: RangePresetId }
  | { preset: "custom"; from: Date; to: Date }

const ACTIVITY_SORT_STORAGE_KEY = "tabup-activity-sort"

function loadSavedActivitySort(): ActivitySort {
  if (typeof window === "undefined") return "receipt_date"
  try {
    const saved = window.localStorage.getItem(ACTIVITY_SORT_STORAGE_KEY)
    if (saved === "created_at" || saved === "receipt_date") return saved
  } catch {
    // Ignore storage access errors.
  }
  return "receipt_date"
}

const DEFAULT_ACTIVITY_RANGE: ActivityRange = { preset: "YTD" }

function getRangeBounds(range: ActivityRange): { start: Date | null; end: Date | null } {
  const now = new Date()
  switch (range.preset) {
    case "MTD":
      return { start: startOfMonth(now), end: null }
    case "YTD":
      return { start: startOfYear(now), end: null }
    case "ALL":
      return { start: null, end: null }
    case "custom":
      return { start: startOfDay(range.from), end: endOfDay(range.to) }
  }
}

function formatRangeLabel(range: ActivityRange): string {
  if (range.preset === "custom") {
    const currentYear = new Date().getFullYear()
    const sameYear = range.from.getFullYear() === currentYear && range.to.getFullYear() === currentYear
    const pattern = sameYear ? "MMM d" : "MMM d, yy"
    const from = format(range.from, pattern)
    const to = format(range.to, pattern)
    return from === to ? from : `${from} – ${to}`
  }
  return range.preset === "ALL" ? "All" : range.preset
}

/**
 * Outline pill that scopes the activity total to MTD / YTD / All or a
 * custom date range picked from DateRangePickerDialog, with the resulting total
 * shown at the end of the pill.
 */
function RangePill({
  value,
  onChange,
  total,
  filterCount,
  onOpenFilters,
}: {
  value: ActivityRange
  onChange: (value: ActivityRange) => void
  total: string
  filterCount: number
  onOpenFilters: () => void
}) {
  const [open, setOpen] = useState(false)
  const isCustom = value.preset === "custom"

  const chipClass = (selected: boolean, fill = true) =>
    cn(
      "flex h-8 items-center justify-center gap-1.5 rounded-full px-2.5 text-xs font-medium transition-colors",
      fill ? "min-w-0 flex-1 basis-0 md:flex-none md:basis-auto" : "shrink-0",
      selected
        ? "bg-foreground text-background"
        : "text-muted-foreground hover:bg-muted hover:text-foreground",
    )

  return (
    <div className="flex h-10 w-full items-center gap-2 rounded-full border border-border bg-background pl-1 pr-1 md:w-auto">
      <div
        role="radiogroup"
        aria-label="Date range"
        className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto md:flex-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {RANGE_PRESETS.map((preset, index) => (
          <NativeSlot
            key={preset.id}
            id={`activity.range.${preset.id}`}
            group="activity.range"
            order={index}
            label={preset.label}
            selected={value.preset === preset.id}
            outline={false}
            onPress={() => onChange({ preset: preset.id })}
          >
            <button
              type="button"
              role="radio"
              aria-checked={value.preset === preset.id}
              onClick={() => onChange({ preset: preset.id })}
              className={chipClass(value.preset === preset.id)}
            >
              {preset.label}
            </button>
          </NativeSlot>
        ))}
        <NativeSlot
          id="activity.range.custom"
          group="activity.range"
          order={RANGE_PRESETS.length}
          label="Custom date range"
          symbol="calendar"
          selected={isCustom}
          outline={false}
          onPress={() => setOpen(true)}
        >
          <button
            type="button"
            role="radio"
            aria-checked={isCustom}
            aria-label="Custom date range"
            onClick={() => setOpen(true)}
            className={chipClass(isCustom)}
          >
            <CalendarDays className="size-3.5" />
          </button>
        </NativeSlot>
        <DateRangePickerDialog
          open={open}
          onOpenChange={setOpen}
          value={isCustom ? { from: value.from, to: value.to } : undefined}
          disabled={{ after: new Date() }}
          onApply={(range) => {
            if (!range.from) return
            onChange({ preset: "custom", from: range.from, to: range.to ?? range.from })
          }}
          onClear={() => onChange({ preset: "YTD" })}
        />
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-2 md:ml-0">
        <span aria-hidden className="h-4 w-px bg-border" />
        <span
          aria-label={`Total for ${formatRangeLabel(value)}`}
          className="pr-0.5 text-sm font-medium tabular-nums text-foreground"
        >
          {total}
        </span>
        <NativeSlot
          id="activity.filter"
          group="activity.filter"
          label={filterCount > 0 ? `Filter and sort expenses, ${filterCount} filters active` : "Filter and sort expenses"}
          symbol="line.3.horizontal.decrease"
          badge={filterCount > 0}
          selected={filterCount > 0}
          outline={false}
          onPress={onOpenFilters}
        >
          <button
            type="button"
            onClick={onOpenFilters}
            aria-label={filterCount > 0 ? `Filter and sort expenses, ${filterCount} filters active` : "Filter and sort expenses"}
            className={cn(
              "relative flex size-8 items-center justify-center rounded-full transition-colors",
              filterCount > 0
                ? "bg-foreground text-background"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <Settings2 className="size-4" />
            {filterCount > 0 && (
              <span
                aria-hidden
                className="absolute -right-0.5 -top-0.5 flex size-4 items-center justify-center rounded-full border border-background bg-primary text-[10px] font-semibold leading-none text-primary-foreground"
              >
                {filterCount}
              </span>
            )}
          </button>
        </NativeSlot>
      </div>
    </div>
  )
}

type SignalFilter = "all" | "budget" | "date"

const SIGNAL_FILTERS: { id: SignalFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "budget", label: "Trackers" },
  { id: "date", label: "Reminders" },
]

// Activity | Signals switcher — same SegmentedControl as the POC (muted track,
// selected pill uses background so it reads as a darker chip in dark mode).
function ActivityTabs({
  value,
  onChange,
}: {
  value: "activity" | "signals"
  onChange: (value: "activity" | "signals") => void
}) {
  return (
    <SegmentedControl
      aria-label="View"
      value={value}
      onChange={onChange}
      slotGroup="home.tabs"
      options={[
        { value: "activity", label: "Activity", symbol: "list.bullet" },
        { value: "signals", label: "Signals", symbol: "bell" },
      ]}
    />
  )
}

// Signals tab content - a card list of every budget/reminder signal the user has set up
function SignalsList({
  pendingSignals,
  updatingIds,
  activeSignals,
  completedSignals,
  emptyMessage,
  onSelect,
  onDeleteRequest,
}: {
  pendingSignals: readonly PendingSignal[]
  updatingIds: ReadonlySet<string>
  activeSignals: MonitorRow[]
  completedSignals: MonitorRow[]
  emptyMessage: string
  onSelect: (monitor: MonitorRow) => void
  onDeleteRequest: (monitor: MonitorRow) => void
}) {
  if (pendingSignals.length === 0 && activeSignals.length === 0 && completedSignals.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center">
        <p className="text-sm text-muted-foreground">{emptyMessage}</p>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        {pendingSignals.map((signal) => (
          <PendingMonitorItem key={signal.id} signal={signal} />
        ))}
        {activeSignals.map((signal) => (
          <MonitorItem
            key={signal.id}
            monitor={signal}
            isUpdating={updatingIds.has(signal.id)}
            onClick={onSelect}
            onDeleteRequest={onDeleteRequest}
          />
        ))}
      </div>
      {completedSignals.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-medium text-foreground">Completed</h3>
          <div className="flex flex-col gap-3">
            {completedSignals.map((signal) => (
              <MonitorItem
                key={signal.id}
                monitor={signal}
                isUpdating={updatingIds.has(signal.id)}
                onClick={onSelect}
                onDeleteRequest={onDeleteRequest}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// Swipeable History Item Component
function SwipeableHistoryItem({
  receipt,
  pendingDeleteId,
  onDelete,
  onClick,
  onDuplicateClick,
  getImageUrl,
  formatCurrency,
}: {
  receipt: ReceiptRecord
  pendingDeleteId: string | null
  onDelete: () => void
  onClick: () => void
  onDuplicateClick: () => void
  getImageUrl: (pathname: string) => string
  formatCurrency: (amount: number | null) => string
}) {
  const [swipeX, setSwipeX] = useState(0)
  const [isAnimating, setIsAnimating] = useState(false)
  const [isPendingDelete, setIsPendingDelete] = useState(false)

  // Refs - avoid stale closures and bypass passive listener constraints
  const containerRef = useRef<HTMLDivElement>(null)
  const touchStartX = useRef(0)
  const touchStartY = useRef(0)
  // null = undecided, true = horizontal swipe, false = vertical scroll
  const gestureDirection = useRef<boolean | null>(null)
  const didSwipe = useRef(false)

  // Thresholds
  const DIRECTION_LOCK_PX = 6   // px before we commit to a direction
  const ANGLE_RATIO = 1.5       // horizontal must be 1.5× larger than vertical
  // Apple standard: ~50% of element width to confirm delete, 60% max travel
  const DELETE_RATIO = 0.50
  const MAX_RATIO = 0.60

  // Track current swipe position in a ref for use in native touch handlers
  const currentSwipeX = useRef(0)

  // Reset swipe when delete is cancelled (pendingDeleteId changes from this item to null)
  useEffect(() => {
    if (pendingDeleteId !== receipt.id && isPendingDelete) {
      setIsAnimating(true)
      setSwipeX(0)
      currentSwipeX.current = 0
      setIsPendingDelete(false)
    }
  }, [pendingDeleteId, receipt.id, isPendingDelete])

  // Use a native (non-passive) touch listener so preventDefault works
  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    const onTouchStart = (e: TouchEvent) => {
      // If already pending delete, don't allow new swipe
      if (isPendingDelete) return

      touchStartX.current = e.touches[0].clientX
      touchStartY.current = e.touches[0].clientY
      gestureDirection.current = null
      didSwipe.current = false
      currentSwipeX.current = 0
      setIsAnimating(false)
    }

    const onTouchMove = (e: TouchEvent) => {
      if (isPendingDelete) return

      const dx = e.touches[0].clientX - touchStartX.current
      const dy = e.touches[0].clientY - touchStartY.current

      // Commit to a direction once we've moved enough
      if (gestureDirection.current === null) {
        const distance = Math.sqrt(dx * dx + dy * dy)
        if (distance < DIRECTION_LOCK_PX) return
        gestureDirection.current = Math.abs(dx) > Math.abs(dy) * ANGLE_RATIO
      }

      if (!gestureDirection.current) return // vertical - let the page scroll

      // Horizontal swipe - block scroll and update position
      e.preventDefault()

      if (dx < 0) {
        const cardWidth = el.offsetWidth
        const maxSwipe = cardWidth * MAX_RATIO
        const clamped = Math.max(dx, -maxSwipe)
        currentSwipeX.current = clamped
        setSwipeX(clamped)
        didSwipe.current = true
      }
    }

    const onTouchEnd = () => {
      if (isPendingDelete) return
      if (!gestureDirection.current) return

      const cardWidth = containerRef.current?.offsetWidth ?? 300
      const deleteThreshold = cardWidth * DELETE_RATIO
      const finalSwipeX = Math.abs(currentSwipeX.current)

      setIsAnimating(true)

      if (finalSwipeX >= deleteThreshold) {
        // User swiped past threshold - hold in swiped position and trigger delete dialog
        const holdPosition = -cardWidth * DELETE_RATIO
        setSwipeX(holdPosition)
        currentSwipeX.current = holdPosition
        setIsPendingDelete(true)
        onDelete()
        // Clear didSwipe after click window passes
        setTimeout(() => { didSwipe.current = false }, 100)
      } else {
        // Didn't reach threshold - snap back
        setSwipeX(0)
        currentSwipeX.current = 0
        // Clear didSwipe after click window passes
        setTimeout(() => { didSwipe.current = false }, 100)
      }
    }

    el.addEventListener('touchstart', onTouchStart, { passive: true })
    el.addEventListener('touchmove', onTouchMove, { passive: false })
    el.addEventListener('touchend', onTouchEnd, { passive: true })

    return () => {
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
      el.removeEventListener('touchend', onTouchEnd)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onDelete, isPendingDelete])

  const isProcessing = receipt.processing_status === 'pending' || receipt.processing_status === 'processing'

  const handleClick = () => {
    // Don't allow opening receipts that are still processing
    if (!didSwipe.current && !isPendingDelete && !isProcessing) onClick()
  }

  const absSwipeX = Math.abs(swipeX)
  const cardWidth = containerRef.current?.offsetWidth ?? 300
  const pastThreshold = absSwipeX >= cardWidth * DELETE_RATIO

  return (
    <div className="relative overflow-hidden rounded-2xl">
      {/* Delete background revealed on swipe */}
      {absSwipeX > 0 && (
        <div
          className={`absolute inset-0 flex items-center justify-end rounded-2xl pr-4 md:hidden transition-colors duration-100 ${pastThreshold ? "bg-destructive" : "bg-destructive/70"}`}
        >
          <Trash2 className={`size-5 text-white transition-transform duration-100 ${pastThreshold ? "scale-110" : "scale-100"}`} />
        </div>
      )}

      {/* Main card */}
      <div
        ref={containerRef}
        className={`${RECEIPT_CARD_CLASSES} ${isProcessing ? 'cursor-default opacity-70' : 'cursor-pointer hover:bg-muted/50'}`}
        onClick={handleClick}
        style={{
          transform: absSwipeX > 0 ? `translateX(${swipeX}px)` : 'translateX(0)',
          transition: isAnimating ? 'transform 0.25s cubic-bezier(0.25, 1, 0.5, 1)' : 'none',
          willChange: 'transform',
        }}
      >
        <ReceiptCardContent
          thumbnailKind={receiptThumbnailKind(receipt.image_pathname, receipt.tags, {
            source: receipt.source,
            hasEmailHtml: receipt.has_email_html,
          })}
          previewUrl={receipt.thumbnail_url}
          imageUrl={receipt.image_pathname ? getImageUrl(receipt.image_pathname) : null}
          title={
            receipt.processing_status === 'pending' || receipt.processing_status === 'processing'
              ? "Processing..."
              : receipt.processing_status === 'failed'
                ? "Processing failed"
                : receipt.vendor_name || "Unknown"
          }
          titleClassName={
            receipt.processing_status === 'pending' || receipt.processing_status === 'processing'
              ? "text-muted-foreground animate-pulse"
              : receipt.processing_status === 'failed'
                ? "text-destructive"
                : ""
          }
          dateLabel={
            receipt.receipt_date
              ? (() => {
                  const date = parseLocalDate(receipt.receipt_date)
                  const currentYear = new Date().getFullYear()
                  return format(date, date.getFullYear() === currentYear ? "MMM d" : "MMM d, yyyy")
                })()
              : "-"
          }
          amountLabel={formatCurrency(receipt.total_amount)}
          actions={
            <>
              {receipt.duplicate_status === 'potential' && (
                <button
                  className="flex items-center justify-center size-6 rounded-full bg-destructive/10 hover:bg-destructive/20 transition-colors"
                  title={receipt.duplicate_reason || 'Potential duplicate detected'}
                  onClick={(e) => { e.stopPropagation(); onDuplicateClick() }}
                >
                  <Copy className="size-3.5 text-destructive" />
                </button>
              )}
            </>
          }
          trailing={
            <Button
              variant="trash"
              size="icon"
              onClick={(e) => { e.stopPropagation(); onDelete() }}
              className="size-7 shrink-0"
              aria-label="Delete expense"
            >
              <Trash2 className="size-3.5" />
            </Button>
          }
        />
      </div>
    </div>
  )
}

type ActivityListItem =
  | { type: "year"; year: number }
  | { type: "receipt"; receipt: ReceiptRecord }

function ActivityReceiptList({
  items,
  pendingDeleteId,
  onDelete,
  onClick,
  onDuplicateClick,
  getImageUrl,
  formatCurrency,
}: {
  items: ActivityListItem[]
  pendingDeleteId: string | null
  onDelete: (receipt: ReceiptRecord) => void
  onClick: (receipt: ReceiptRecord) => void
  onDuplicateClick: (receipt: ReceiptRecord) => void
  getImageUrl: (pathname: string) => string
  formatCurrency: (amount: number | null) => string
}) {
  return (
    <div className="flex flex-col gap-3">
      {items.map((item) => {
        if (item.type === "year") {
          return (
            <h3
              key={`year-${item.year}`}
              className="mt-2 text-xs font-medium uppercase tracking-wide text-muted-foreground first:mt-0"
            >
              {item.year}
            </h3>
          )
        }
        const receipt = item.receipt
        return (
          <SwipeableHistoryItem
            key={receipt.id}
            receipt={receipt}
            pendingDeleteId={pendingDeleteId}
            onDelete={() => onDelete(receipt)}
            onClick={() => onClick(receipt)}
            onDuplicateClick={() => onDuplicateClick(receipt)}
            getImageUrl={getImageUrl}
            formatCurrency={formatCurrency}
          />
        )
      })}
    </div>
  )
}

function ReceiptParserPageContent() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const {
    assistant,
    setFabAction,
    setFabLabel,
    setCameraAction,
    setSearchAction,
    isSearchOpen,
    setIsSearchOpen,
    setDockHidden,
    setActiveHomeTab,
    chatsPanelOpen,
    setChatsPanelOpen,
  } = useAssistantContext()

  // Sign out after 7 days of inactivity
  useInactivityLogout()

  // Upload state
  const [user, setUser] = useState<User | null>(null)
  const [isCheckingAuth, setIsCheckingAuth] = useState(true)
  const [isDragging, setIsDragging] = useState(false)

  // Upload queue state
  const [uploadQueue, setUploadQueue] = useState<UploadItem[]>([])

  // SWR fetcher for receipts - only treat confirmed auth loss as logout.
  // Network/5xx/timeouts must not bounce a signed-in user back to /auth/login.
  const receiptsFetcher = useCallback(async (url: string) => {
    const user = auth.currentUser;
    if (!user) return [];
    const token = await user.getIdToken()
    if (!token) {
      await auth.signOut()
      navigate('/auth/login')
      return []
    }

    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 15000) // 15s timeout
    const fetchedAt = Date.now()

    try {
      const response = await fetch(url, {
        headers: { 'Authorization': `Bearer ${token}` },
        signal: controller.signal,
      })

      if (response.status === 401) {
        try {
          const firebaseUser = auth.currentUser;
          if (firebaseUser) {
            const newToken = await firebaseUser.getIdToken(true);
            const retryResponse = await fetch(url, {
              headers: { 'Authorization': `Bearer ${newToken}` },
            })
            if (retryResponse.ok) {
              const data = await retryResponse.json()
              const receipts = data.receipts || data
              noteReceiptListFetch(receipts, fetchedAt)
              return receipts
            }
          }
        } catch {
          // token refresh failed
        }
        await auth.signOut()
        navigate('/auth/login')
        return []
      }

      if (!response.ok) throw new Error('Failed to fetch receipts')
      const data = await response.json()
      const receipts = data.receipts || data
      noteReceiptListFetch(receipts, fetchedAt)
      return receipts
    } finally {
      clearTimeout(timeoutId)
    }
  }, [navigate])

  // Keyword + opt-in AI Deep Search - scoped to Activity vs Signals (mirrors v0).
  // Keyword filtering is instant; deep search only runs when the user taps
  // Deep Search. `semanticIds` stays null until that round-trip resolves.
  const [searchQuery, setSearchQuery] = useState("")
  const [isSemanticSearching, setIsSemanticSearching] = useState(false)
  const [semanticIds, setSemanticIds] = useState<Set<string> | null>(null)
  const trimmedSearchQuery = searchQuery.trim()
  const deepSearchRequestRef = useRef(0)
  const [sortBy, setSortBy] = useState<ActivitySort>(loadSavedActivitySort)
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc")

  useEffect(() => {
    try {
      window.localStorage.setItem(ACTIVITY_SORT_STORAGE_KEY, sortBy)
    } catch {
      // Ignore storage access errors.
    }
  }, [sortBy])
  // Activity date range - MTD / YTD / All / custom. Scopes the total and the
  // expense list (search temporarily ignores the range so every match shows).
  const [activityRange, setActivityRange] = useState<ActivityRange>(DEFAULT_ACTIVITY_RANGE)
  const [activityFilters, setActivityFilters] = useState<ActivityFilters>(EMPTY_FILTERS)
  const [isFilterOpen, setIsFilterOpen] = useState(false)
  const [deleteReceipt, setDeleteReceipt] = useState<ReceiptRecord | null>(null)
  const [deleteSignal, setDeleteSignal] = useState<MonitorRow | null>(null)
  const [isDeletingSignal, setIsDeletingSignal] = useState(false)

  // Groups state
  const [groups, setGroups] = useState<ReceiptGroup[]>([])

  // Duplicate info modal state
  const [duplicateModalReceipt, setDuplicateModalReceipt] = useState<ReceiptRecord | null>(null)
  const [duplicateModalOriginal, setDuplicateModalOriginal] = useState<ReceiptRecord | null>(null)
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null)
  const [lightboxPathname, setLightboxPathname] = useState<string | null>(null)

  // Camera modal state
  const [isCameraOpen, setIsCameraOpen] = useState(false)

  // Mobile tab state
  const [mobileActiveTab, setMobileActiveTab] = useState<"camera" | "history">("history")
  const [mobileHistoryScrolled, setMobileHistoryScrolled] = useState(false)
  const [desktopActivityScrolled, setDesktopActivityScrolled] = useState(false)
  const isMobile = useIsMobile()
  const activityView = searchParams.get('tab') === 'signals' ? 'signals' : 'activity'
  const setActivityView = (view: 'activity' | 'signals') => {
    const next = new URLSearchParams(searchParams)
    if (view === 'signals') next.set('tab', 'signals')
    else next.delete('tab')
    setSearchParams(next, { replace: true })
  }

  // Manual entry type select modal state
  const [isTypeSelectOpen, setIsTypeSelectOpen] = useState(false)

  // Mobile FAB sheet state
  const [isFabOpen, setIsFabOpen] = useState(false)
  const [creatingEntryType, setCreatingEntryType] = useState<"regular" | "mileage" | null>(null)

  // Signals (Signals tab content)
  const { monitors, isLoading: isLoadingMonitors } = useMonitors(!!user)
  const pendingSignals = usePendingSignals()
  const updatingSignalIds = useUpdatingSignalIds()
  const activeSignals = monitors.filter((m) => m.status !== "completed")
  const completedSignals = monitors.filter((m) => m.status === "completed")
  const [signalFilter, setSignalFilter] = useState<SignalFilter>("all")

  // Clicking a signal launches its dedicated view page (not the edit form)
  const openSignal = (monitor: MonitorRow) => {
    navigate(`/signals/${monitor.id}`)
  }

  // Manual signal create dialog state (primary path for adding a signal)
  const [isManualSignalOpen, setIsManualSignalOpen] = useState(false)

  // Adding a signal is channeled through the assistant: open the chat and
  // focus its input so the user can describe the signal in plain language.
  const startSignalViaAssistant = useCallback(() => {
    assistant.changeOpen(true)
    requestAnimationFrame(() => assistant.textareaRef.current?.focus())
  }, [assistant])
  // `assistant` is a fresh object every provider render, so a ref keeps the
  // fabAction-registration effect below from depending on it directly (which
  // would loop: setFabAction -> provider re-render -> new assistant -> repeat).
  const startSignalViaAssistantRef = useRef(startSignalViaAssistant)
  startSignalViaAssistantRef.current = startSignalViaAssistant

  // Report which tab is active so the assistant's suggestions/placeholder -
  // and the floating "+" launcher - can match the Signals tab.
  useEffect(() => {
    setActiveHomeTab(activityView)
  }, [activityView, setActiveHomeTab])

  // Give the shared assistant dock the home screen's "+" action: opens the
  // Add Expense sheet on the Activity tab, or the manual signal editor on
  // the Signals tab.
  useEffect(() => {
    if (activityView === "signals") {
      setFabAction(() => setIsManualSignalOpen(true))
      setFabLabel("Add signal")
    } else {
      setFabAction(() => setIsFabOpen(true))
      setFabLabel("Add expense")
    }
    return () => setFabAction(null)
  }, [setFabAction, setFabLabel, activityView])

  useEffect(() => subscribeManualEntryRequest(() => setIsFabOpen(true)), [])

  // Direct path from the launcher's camera icon to the fullscreen inline camera.
  useEffect(() => {
    setCameraAction(() => setMobileActiveTab("camera"))
    return () => setCameraAction(null)
  }, [setCameraAction])

  // Closing search clears the query so reopening it starts fresh.
  useEffect(() => {
    if (!isSearchOpen) {
      setSearchQuery("")
      setSemanticIds(null)
    }
  }, [isSearchOpen])

  // Search is keyword-only by default. AI Deep Search only runs when the user
  // asks for it; its results are discarded as soon as the query or tab changes.
  useEffect(() => {
    deepSearchRequestRef.current += 1
    setSemanticIds(null)
    setIsSemanticSearching(false)
  }, [trimmedSearchQuery, activityView])

  const runDeepSearch = useCallback(async () => {
    if (!trimmedSearchQuery) return
    const firebaseUser = auth.currentUser
    if (!firebaseUser) return
    const requestId = ++deepSearchRequestRef.current
    setIsSemanticSearching(true)
    try {
      const token = await firebaseUser.getIdToken()
      const response = await fetch("/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          query: trimmedSearchQuery,
          scope: activityView === "signals" ? "monitors" : "receipts",
        }),
      })
      if (requestId !== deepSearchRequestRef.current) return
      if (response.status === 402) {
        const body = await response.json().catch(() => null)
        if (isLimitReachedPayload(body)) emitLimitReached(body)
        return
      }
      if (!response.ok) return
      const { ids } = (await response.json()) as { ids: string[] }
      if (requestId !== deepSearchRequestRef.current) return
      setSemanticIds(new Set(ids))
    } catch {
      // Deep search is an optional enhancement - keyword matching still applies.
    } finally {
      if (requestId === deepSearchRequestRef.current) setIsSemanticSearching(false)
    }
  }, [trimmedSearchQuery, activityView])

  // Hide the floating launcher while a fullscreen surface is up.
  useEffect(() => {
    setDockHidden(isCameraOpen || !!lightboxUrl || !!duplicateModalReceipt || (isMobile && mobileActiveTab === "camera"))
  }, [setDockHidden, isCameraOpen, lightboxUrl, duplicateModalReceipt, isMobile, mobileActiveTab])

  // Scroll-based animation state
  const [scrollY, setScrollY] = useState(0)
  const [twilioPhone, setTwilioPhone] = useState<string | null>(null)
  const [inboundEmail, setInboundEmail] = useState<string | null>(null)
  const [contactsLoading, setContactsLoading] = useState(true)
  const [justCopied, setJustCopied] = useState<'phone' | 'email' | null>(null)

  const downloadVCard = () => {
    const lines = ['BEGIN:VCARD', 'VERSION:3.0', 'FN:Tab Up', 'N:Tab Up;;;;']
    if (twilioPhone) lines.push(`TEL;TYPE=CELL:${twilioPhone}`)
    if (inboundEmail) lines.push(`EMAIL:${inboundEmail}`)
    lines.push('END:VCARD')
    const blob = new Blob([lines.join('\r\n')], { type: 'text/vcard' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'Tab Up.vcf'
    a.click()
    URL.revokeObjectURL(url)
  }

  const historySectionRef = useRef<HTMLDivElement>(null)

  // Drag handle state
  const dragHandleRef = useRef<HTMLDivElement>(null)
  const dragStartYRef = useRef<number | null>(null)
  const dragStartScrollRef = useRef<number>(0)

  const onDragHandlePointerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault()
    dragStartYRef.current = e.clientY
    dragStartScrollRef.current = window.scrollY
    dragHandleRef.current?.setPointerCapture(e.pointerId)
  }, [])

  const onDragHandlePointerMove = useCallback((e: React.PointerEvent) => {
    if (dragStartYRef.current === null) return
    e.preventDefault()
    const delta = dragStartYRef.current - e.clientY
    window.scrollTo({ top: dragStartScrollRef.current + delta, behavior: "instant" })
  }, [])

  const onDragHandlePointerUp = useCallback(() => {
    dragStartYRef.current = null
  }, [])

  // Lock body scroll when any modal/overlay is open
  useEffect(() => {
    const isOpen = !!duplicateModalReceipt || !!deleteReceipt || !!deleteSignal || isTypeSelectOpen || isCameraOpen || isFabOpen || isManualSignalOpen
    if (isOpen) {
      const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth
      document.body.style.overflow = 'hidden'
      document.body.style.paddingRight = `${scrollbarWidth}px`
    } else {
      document.body.style.overflow = ''
      document.body.style.paddingRight = ''
    }
    return () => {
      document.body.style.overflow = ''
      document.body.style.paddingRight = ''
    }
  }, [duplicateModalReceipt, deleteReceipt, deleteSignal, isTypeSelectOpen, isCameraOpen, isFabOpen, isManualSignalOpen])

  // Load heic2any script
  useEffect(() => {
    if (typeof window !== "undefined" && !window.heic2any) {
      const script = document.createElement("script")
      script.src = "https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js"
      script.async = true
      document.body.appendChild(script)
      return () => { document.body.removeChild(script) }
    }
  }, [])

  // Scroll listener for fade effect
  useEffect(() => {
    const handleScroll = () => {
      setScrollY(window.scrollY)
    }
    window.addEventListener("scroll", handleScroll, { passive: true })
    return () => window.removeEventListener("scroll", handleScroll)
  }, [])

  // Build the receipts URL with sorting parameters
  const receiptsUrl = useMemo(() => {
    const params = new URLSearchParams({
      sortBy,
      sortOrder,
    })
    return `/api/receipts?${params}`
  }, [sortBy, sortOrder])

  // Poll every 10s only while a receipt is pending or processing. Otherwise
  // refresh on focus and about once a minute.
  const { data: receiptsData, mutate: mutateReceipts, isLoading: isLoadingReceipts } = useSWR<ReceiptRecord[]>(
    !isCheckingAuth && user ? receiptsUrl : null,
    receiptsFetcher,
    {
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
      dedupingInterval: 1000,
      refreshInterval: receiptListRefreshMs,
    }
  )

  // Local receipts state for optimistic updates. Hidden ids cover a refetch
  // that started before the delete and still contains the removed expense.
  const receipts = (receiptsData || []).filter((receipt) => !isReceiptHidden(receipt.id))

  // Launcher's search icon toggles the floating search bar. Only offer it when
  // the active tab has something to search; first-run empty states hide it.
  const hasSearchableItems =
    activityView === "signals"
      ? monitors.length > 0
      : receipts.length > 0 || uploadQueue.length > 0
  useEffect(() => {
    if (!hasSearchableItems) {
      setIsSearchOpen(false)
      setSearchAction(null)
      return
    }
    setSearchAction(() => setIsSearchOpen((prev) => !prev))
    return () => setSearchAction(null)
  }, [hasSearchableItems, setSearchAction, setIsSearchOpen])

  // Restore duplicate modal from URL param when returning from receipt editor
  useEffect(() => {
    const duplicateId = searchParams.get('duplicate')
    if (duplicateId && receipts.length > 0) {
      const receipt = receipts.find(r => r.id === duplicateId)
      if (receipt && receipt.duplicate_status === 'potential') {
        setDuplicateModalReceipt(receipt)
      }
    }
  }, [searchParams, receipts])

  // Fetch the original receipt when duplicate modal opens (handles tag-filtered receipts array)
  useEffect(() => {
    if (!duplicateModalReceipt?.duplicate_of) {
      setDuplicateModalOriginal(null)
      return
    }
    // First try to find it in the already-loaded receipts array
    const inMemory = receipts.find(r => r.id === (duplicateModalReceipt as unknown as ReceiptRecord).duplicate_of)
    if (inMemory) {
      setDuplicateModalOriginal(inMemory)
      return
    }
    // Not in memory (e.g. filtered out by tag) - fetch it directly by ID
    const user = auth.currentUser;
    if (!user) return;
    user.getIdToken().then(token => {
      if (!token) return
      fetch(`/api/receipts?id=${(duplicateModalReceipt as unknown as ReceiptRecord).duplicate_of}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
        .then(r => r.json())
        .then(data => {
          const found = (data.receipts || data)?.[0] ?? null
          setDuplicateModalOriginal(found)
        })
        .catch(() => setDuplicateModalOriginal(null))
    }).catch(() => setDuplicateModalOriginal(null));
  }, [duplicateModalReceipt, receipts])

  // Helper to add receipt optimistically
  const addReceiptToList = useCallback((receipt: ReceiptRecord) => {
    mutateReceipts((current) => [receipt, ...(current || [])], { revalidate: false })
  }, [mutateReceipts])

  // HISTORY_TOP is the margin-top of the history section.
  // On desktop: mt-[560px]. On mobile: calc(75vh - 52px).
  // The sticky header (~52px tall) sits on top once scrollY > HISTORY_TOP.
  const HEADER_H = 52    // approx sticky header height in px
  const GAP_H = 12    // gap between cards in px

  const HISTORY_TOP = typeof window !== 'undefined' && window.innerWidth < 768
    ? window.innerHeight * 0.75 - HEADER_H
    : 560

  const historySectionTop = scrollY > HISTORY_TOP + HEADER_H  // border disappears once heading scrolls past fixed header to viewport top
  const tableScrolled = scrollY > HISTORY_TOP + HEADER_H + 10  // hairline appears 10px after items start colliding with header

  useEffect(() => {
    const unsubscribe = auth.onAuthStateChanged(async (firebaseUser) => {
      try {
        if (!firebaseUser) {
          navigate('/auth/login')
          return;
        }
        // Map Firebase user to the local User shape
        setUser({ id: firebaseUser.uid, email: firebaseUser.email ?? '' })
        setIsCheckingAuth(false)

        // Fetch groups, Twilio phone, and inbound email
        const token = await firebaseUser.getIdToken()
        if (token) {
          try {
            const [groupsRes, phoneRes, emailRes] = await Promise.all([
              fetch('/api/groups', { headers: { 'Authorization': `Bearer ${token}` } }),
              fetch('/api/settings/twilio-config', { headers: { 'Authorization': `Bearer ${token}` } }),
              fetch('/api/settings/inbound-email', { headers: { 'Authorization': `Bearer ${token}` } }),
            ])
            if (groupsRes.ok) {
              const data = await groupsRes.json()
              setGroups(data.groups || [])
            }
            if (phoneRes.ok) {
              const data = await phoneRes.json()
              setTwilioPhone(data.phoneNumber || null)
            }
            if (emailRes.ok) {
              const data = await emailRes.json()
              setInboundEmail(data.email || null)
            }
          } catch (err) {
            console.error('Failed to fetch groups/contacts:', err)
          } finally {
            setContactsLoading(false)
          }
        }
      } catch {
        navigate('/auth/login')
      }
    });

    return () => unsubscribe();
  }, [navigate])

  const validateFile = (file: File): string | null => {
    const isPdfFile = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
    const isValidType = ACCEPTED_FILE_TYPES.includes(file.type) || isPdfFile
    if (!isValidType) return `Invalid file type. Please upload: JPEG, PNG, WEBP, HEIC, GIF, or PDF`
    if (file.size > MAX_FILE_SIZE_BYTES) return `File too large. Maximum size is ${MAX_FILE_SIZE_MB}MB`
    return null
  }

  const dragCounterRef = useRef(0)

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault()
  }, [])

  const handleDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    // Ignore in-page drags (e.g. text selection) so the upload overlay only
    // appears for real file drops from the OS / another app.
    if (!e.dataTransfer.types.includes("Files")) return
    dragCounterRef.current += 1
    setIsDragging(true)
  }, [])

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    dragCounterRef.current -= 1
    if (dragCounterRef.current === 0) setIsDragging(false)
  }, [])

  const processQueueItem = useCallback(async (item: UploadItem) => {
    const user = auth.currentUser;
    if (!user) return;
    const token = await user.getIdToken()
    if (!token) return

    let processedFile = item.file
    let finalMediaType = item.file.type

    // Update status to converting if HEIC
    const isHeic = item.file.type === "image/heic" ||
      item.file.type === "image/heif" ||
      item.file.name.toLowerCase().endsWith(".heic") ||
      item.file.name.toLowerCase().endsWith(".heif")

    if (isHeic) {
      setUploadQueue(q => q.map(i => i.id === item.id ? { ...i, status: "converting" as const } : i))
      try {
        if (typeof window !== "undefined" && window.heic2any) {
          console.log('[v0] Converting HEIC file:', item.file.name, 'size:', item.file.size)
          const converted = await window.heic2any({ blob: item.file, toType: "image/jpeg", quality: 0.9 })
          // heic2any can return an array for multi-image HEIC files
          const blob = Array.isArray(converted) ? converted[0] : converted

          if (!blob || blob.size === 0) {
            throw new Error('HEIC conversion produced empty result')
          }

          console.log('[v0] HEIC conversion successful, new size:', blob.size)
          processedFile = new File([blob], item.file.name.replace(/\.heic$/i, ".jpg").replace(/\.heif$/i, ".jpg"), { type: "image/jpeg" })
          finalMediaType = "image/jpeg"
        } else {
          // heic2any not loaded - provide helpful error
          console.error('[v0] heic2any not available')
          setUploadQueue(q => q.map(i => i.id === item.id ? { ...i, status: "error" as const, error: "HEIC converter not loaded. Please refresh the page and try again." } : i))
          return
        }
      } catch (heicError) {
        console.error('[v0] HEIC conversion failed:', heicError)
        setUploadQueue(q => q.map(i => i.id === item.id ? { ...i, status: "error" as const, error: "Failed to convert HEIC image. Try converting to JPEG first." } : i))
        return
      }
    }

    // Validate the processed file before continuing
    if (!processedFile || processedFile.size === 0) {
      console.error('[v0] Processed file is empty or invalid')
      setUploadQueue(q => q.map(i => i.id === item.id ? { ...i, status: "error" as const, error: "File is empty or corrupted" } : i))
      return
    }

    // Update status to uploading (background processing will continue on server)
    const abortController = new AbortController()
    setUploadQueue(q => q.map(i => i.id === item.id ? { ...i, status: "processing" as const, abortController } : i))

    try {
      // Use background upload - file is uploaded and AI parsing happens server-side
      // This returns immediately after file upload, allowing navigation away
      console.log('[v0] Background upload: starting, file size:', processedFile.size, 'bytes, type:', finalMediaType)

      const formData = new FormData()
      formData.append('file', processedFile)

      const uploadResponse = await fetch('/api/receipts/background-upload', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}`, 'X-Receiptly-Client': 'web' },
        body: formData,
        signal: abortController.signal,
      })

      // Check response content type to handle non-JSON errors
      const contentType = uploadResponse.headers.get('content-type')
      if (!contentType?.includes('application/json')) {
        const text = await uploadResponse.text()
        console.error('[v0] Non-JSON response:', uploadResponse.status, text.substring(0, 500))
        if (uploadResponse.status === 413) {
          throw new Error('File is too large. Please try a smaller image.')
        }
        if (uploadResponse.status >= 500) {
          throw new Error('Server error. Please try again in a moment.')
        }
        throw new Error('Unexpected server response. Please try again.')
      }

        const uploadData = await uploadResponse.json()
        console.log('[v0] Background upload response:', uploadResponse.status, uploadData.success ? 'success' : 'failed')

        if (!uploadResponse.ok) {
          console.error('[v0] Background upload failed:', uploadData)
          if (uploadResponse.status === 402 && isLimitReachedPayload(uploadData)) {
            emitLimitReached(uploadData)
            setUploadQueue(q => q.filter(i => i.id !== item.id))
            return
          }
        // Handle duplicate file detection - show as duplicate, not error
        if (uploadResponse.status === 409 && uploadData.duplicateType === 'file_hash' && uploadData.existingReceiptId) {
          // Mark as duplicate so user can click to view existing receipt
          setUploadQueue(q => q.map(i => i.id === item.id ? {
            ...i,
            status: "duplicate" as const,
            receiptId: uploadData.existingReceiptId,
            error: uploadData.message
          } : i))
          return // Don't throw error, we've handled it
        }
        throw new Error(uploadData.details || uploadData.error || "Failed to upload expense")
      }

      // Don't add pending receipt to list - SWR polling will pick it up once processing completes
      if (uploadData.receipt) {
        // Store receiptId and keep status as "saving" until background processing completes
        setUploadQueue(q => q.map(i => i.id === item.id ? {
          ...i,
          status: "saving" as const,
          receiptId: uploadData.receipt.id
        } : i))
        // Pull the pending row now so the 10-second poll starts without waiting out the idle interval.
        mutateReceipts()
      } else {
        // No receipt returned, mark as done
        setUploadQueue(q => q.map(i => i.id === item.id ? { ...i, status: "done" as const } : i))
      }

      // Polling is handled by the useEffect that watches for pending receipts

    } catch (err) {
      // If the fetch was aborted by the user, silently remove from queue
      if (err instanceof Error && err.name === 'AbortError') {
        setUploadQueue(q => q.filter(i => i.id !== item.id))
        return
      }
      const errMsg = err instanceof Error ? err.message : "Upload failed"
      setUploadQueue(q => q.map(i => i.id === item.id ? { ...i, status: "error" as const, error: errMsg } : i))
    }
  }, [addReceiptToList, mutateReceipts])

  const addFilesToQueue = useCallback(async (files: FileList | File[]) => {
    const fileArray = Array.from(files)
    const limitPayload = await fetchScanLimitPayload()
    if (limitPayload) {
      emitLimitReached(limitPayload)
      return
    }
    const newItems: UploadItem[] = fileArray.map(file => ({
      id: `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      file,
      status: "pending" as const,
      preview: URL.createObjectURL(file),
    }))

    setUploadQueue(q => [...q, ...newItems])

    // Start processing each item
    newItems.forEach(item => processQueueItem(item))
  }, [processQueueItem])

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    dragCounterRef.current = 0
    setIsDragging(false)
    const files = e.dataTransfer.files
    if (files.length > 0) addFilesToQueue(files)
  }, [addFilesToQueue])

  const handleFileInput = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (files && files.length > 0) {
      addFilesToQueue(files)
    }
    // Reset input so same file can be selected again
    e.target.value = ''
  }, [addFilesToQueue])

  // Auto-hide pill after all uploads complete successfully (with delay)

  // Watch receipts list and mark queue items as "done" when their receipt is fully processed
  useEffect(() => {
    if (!receipts.length || !uploadQueue.length) return

    // Find queue items that have a receiptId and are waiting for processing
    const waitingItems = uploadQueue.filter(item =>
      item.receiptId && item.status === "saving"
    )

    if (waitingItems.length === 0) return

    // Check each waiting item against the receipts list
    const updates: { id: string; done: boolean; remove?: boolean }[] = []
    for (const item of waitingItems) {
      const receipt = receipts.find(r => r.id === item.receiptId)
      if (receipt && receipt.processing_status === 'completed') {
        // If it's a duplicate, remove the local item so the remote version shows (allows click to compare)
        if (receipt.duplicate_status === 'potential') {
          updates.push({ id: item.id, done: true, remove: true })
        } else {
          updates.push({ id: item.id, done: true })
        }
      } else if (receipt && receipt.processing_status === 'failed') {
        // Remove failed items so the remote version shows (with error details)
        updates.push({ id: item.id, done: true, remove: true })
      }
    }

    // Update or remove queue items that are now complete
    if (updates.length > 0) {
      setUploadQueue(q => {
        // First filter out items that should be removed
        const toRemove = new Set(updates.filter(u => u.remove).map(u => u.id))
        const filtered = q.filter(item => !toRemove.has(item.id))

        // Then mark remaining items as done
        return filtered.map(item => {
          const update = updates.find(u => u.id === item.id && !u.remove)
          if (update) {
            return { ...item, status: "done" as const }
          }
          return item
        })
      })
    }
  }, [receipts, uploadQueue])

  // Handlers for inline upload queue
  const handleDismissUploadItem = useCallback((id: string) => {
    setUploadQueue(q => q.filter(item => item.id !== id))
  }, [])

  const handleAbortUploadItem = useCallback((id: string) => {
    setUploadQueue(q => {
      const item = q.find(i => i.id === id)
      if (!item) return q

      // Cancel the in-flight upload fetch if still in progress
      if (item.abortController) {
        item.abortController.abort()
      }

      // If a receipt record was already created on the server, delete it asynchronously
      if (item.receiptId) {
        const firebaseUser = auth.currentUser;
        if (firebaseUser) {
          firebaseUser.getIdToken().then(token => {
            if (token) {
              fetch('/api/receipts', {
                method: 'DELETE',
                headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ id: item.receiptId }),
              }).catch(err => console.error('[v0] Failed to delete aborted receipt:', err))
            }
          })
        }
      }

      return q.filter(i => i.id !== id)
    })
  }, [])

  const handleClearCompletedUploads = useCallback(() => {
    setUploadQueue(q => q.filter(item => item.status === "error"))
  }, [])

  const handleSort = (column: ActivitySort) => {
    if (sortBy === column) {
      setSortOrder(sortOrder === "asc" ? "desc" : "asc")
    } else {
      setSortBy(column)
      setSortOrder("desc")
    }
  }

  const handleDelete = async () => {
    const receipt = deleteReceipt
    if (!receipt) return
    const user = auth.currentUser
    if (!user) {
      toast.error('You must be signed in')
      return
    }

    setDeleteReceipt(null)
    removeReceiptFromLists(receipt.id)

    try {
      const token = await user.getIdToken()
      if (!token) throw new Error('You must be signed in')
      const response = await fetch('/api/receipts', {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ id: receipt.id }),
      })
      if (!response.ok) {
        const body = await response.json().catch(() => null)
        throw new Error(body?.error || 'Failed to delete expense')
      }
      revalidateMonitors()
      await commitDeletedReceipt(receipt.id)
    } catch (error) {
      restoreReceiptInLists(receipt)
      toast.error(error instanceof Error ? error.message : 'Failed to delete expense')
    }
  }

  const handleDeleteSignal = async () => {
    if (!deleteSignal) return

    setIsDeletingSignal(true)
    try {
      await deleteMonitorRequest(deleteSignal.id)
      revalidateMonitors()
      setDeleteSignal(null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to delete signal")
    } finally {
      setIsDeletingSignal(false)
    }
  }

  const handleKeepReceipt = async (receipt: ReceiptRecord) => {
    const user = auth.currentUser;
    if (!user) return;
    const token = await user.getIdToken()
    if (!token) return

    try {
      await fetch('/api/receipts', {
        method: 'PATCH',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ id: receipt.id, duplicate_status: 'dismissed' }),
      })
      mutateReceipts((current) => (current || []).map(r => r.id === receipt.id ? {
        ...r,
        duplicate_status: 'dismissed',
        duplicate_of: null,
        duplicate_confidence: null,
        duplicate_reason: null,
      } : r), { revalidate: false })
    } catch (error) {
      console.error('Failed to clear duplicate status:', error)
    }
  }

  const formatCurrency = (amount: number | null) => {
    if (amount === null) return "-"
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount)
  }

  // Keyword match against a receipt's visible fields. Semantic/deep matches
  // are OR'd in below after the user explicitly runs Deep Search.
  const receiptMatchesKeyword = (receipt: ReceiptRecord, query: string) =>
    matchesBasicSearch(
      [
        receipt.vendor_name,
        receipt.notes,
        ...(receipt.tags ?? []),
        receipt.total_amount !== null ? receipt.total_amount.toFixed(2) : null,
        receipt.receipt_date,
      ],
      query,
    )

  const monitorMatchesKeyword = (monitor: MonitorRow, query: string) => {
    const config = monitor.config as unknown as Record<string, unknown>
    const chipValues = Array.isArray(config.matchValues)
      ? config.matchValues
          .map((chip) => (typeof chip === "string" ? chip : (chip as { value?: string })?.value))
          .filter((value): value is string => Boolean(value))
      : []
    const parts = [monitor.name, ...chipValues]
    if (typeof config.label === "string") parts.push(config.label)
    if (typeof config.vendorName === "string") parts.push(config.vendorName)
    return matchesBasicSearch(parts, query)
  }

  const searchNeedle = trimmedSearchQuery
  const receiptMatchesSearch = (receipt: ReceiptRecord) =>
    !searchNeedle || receiptMatchesKeyword(receipt, searchNeedle) || (semanticIds?.has(receipt.id) ?? false)
  const monitorMatchesSearch = (monitor: MonitorRow) =>
    !searchNeedle || monitorMatchesKeyword(monitor, searchNeedle) || (semanticIds?.has(monitor.id) ?? false)

  const filteredReceipts = receipts.filter((receipt) => {
    // Soft-deleted receipts live in the recycle bin
    if (receipt.is_deleted || receipt.deleted_at) return false

    // Exclude receipts that are still processing - they'll appear in the upload queue instead
    const isProcessing = receipt.processing_status === 'pending' || receipt.processing_status === 'processing'
    if (isProcessing) return false

    // Exclude failed receipts - they'll appear in the upload queue
    if (receipt.processing_status === 'failed') return false

    // Exclude potential duplicates - they'll appear in the upload queue for review
    if (receipt.duplicate_status === 'potential') return false

    if (!receiptMatchesSearch(receipt)) return false
    if (!receiptMatchesFilters(receipt, activityFilters)) return false

    return true
  })

  const activeFilterCount = countActiveFilters(activityFilters)
  const settledReceipts = receipts.filter(
    (receipt) =>
      !receipt.is_deleted &&
      !receipt.deleted_at &&
      receipt.processing_status !== 'pending' &&
      receipt.processing_status !== 'processing' &&
      receipt.processing_status !== 'failed' &&
      receipt.duplicate_status !== 'potential',
  )
  const filterOptions = buildFilterOptions(settledReceipts)
  const hasUngroupedReceipts = settledReceipts.some((receipt) => !receipt.group_id)
  const activeFilterChips = [
    ...activityFilters.groups.map((value) => ({
      kind: "groups" as const,
      value,
      label: value === UNGROUPED ? "No group" : (groups.find((group) => group.id === value)?.name ?? "Group"),
    })),
    ...activityFilters.tags.map((value) => ({ kind: "tags" as const, value, label: value })),
    ...activityFilters.vendors.map((value) => ({
      kind: "vendors" as const,
      value,
      label: filterOptions.vendors.find((option) => option.value === value)?.label ?? value,
    })),
  ]

  const getReceiptDate = (receipt: ReceiptRecord) =>
    receipt.receipt_date ? parseLocalDate(receipt.receipt_date) : new Date(receipt.created_at)

  const { start: rangeStart, end: rangeEnd } = getRangeBounds(activityRange)
  const rangedReceipts = filteredReceipts.filter((receipt) => {
    const date = getReceiptDate(receipt)
    if (rangeStart && date < rangeStart) return false
    if (rangeEnd && date > rangeEnd) return false
    return true
  })
  const rangeTotal = rangedReceipts.reduce((sum, receipt) => sum + (receipt.total_amount ?? 0), 0)

  // An active search ignores the date range so every match is visible.
  const listReceipts = searchNeedle ? filteredReceipts : rangedReceipts

  const matchesSignalFilter = (monitor: MonitorRow) =>
    signalFilter === "all" || monitor.type === signalFilter
  const searchedActiveSignals = activeSignals.filter((m) => matchesSignalFilter(m) && monitorMatchesSearch(m))
  const searchedCompletedSignals = completedSignals.filter((m) => matchesSignalFilter(m) && monitorMatchesSearch(m))
  const signalsEmptyMessage =
    monitors.length === 0
      ? "Tap + to set up a budget signal or reminder - or ask the assistant to do it for you."
      : searchNeedle
        ? "No signals found"
        : signalFilter === "budget"
          ? "No trackers"
          : signalFilter === "date"
            ? "No reminder signals"
            : "No signals found"

  // Get receipts for uploader queue: pending, processing, failed, and potential duplicates
  const processingReceipts = receipts.filter(
    (receipt) =>
      receipt.processing_status === 'pending' ||
      receipt.processing_status === 'processing' ||
      receipt.processing_status === 'failed' ||
      receipt.duplicate_status === 'potential'
  )

  listReceipts.sort((a, b) => {
    // For date-based sorts, use created_at as fallback when receipt_date is null
    if (sortBy === "receipt_date") {
      const aDate = a.receipt_date ? parseLocalDate(a.receipt_date).getTime() : new Date(a.created_at).getTime()
      const bDate = b.receipt_date ? parseLocalDate(b.receipt_date).getTime() : new Date(b.created_at).getTime()
      return sortOrder === "desc" ? bDate - aDate : aDate - bDate
    }
    const aDate = new Date(a.created_at).getTime()
    const bDate = new Date(b.created_at).getTime()
    return sortOrder === "desc" ? bDate - aDate : aDate - bDate
  })

  const showYearLabels =
    sortBy === "receipt_date" &&
    new Set(listReceipts.map((receipt) => getReceiptDate(receipt).getFullYear())).size > 1
  let previousYear: number | null = null
  const listItems: ActivityListItem[] = listReceipts.flatMap((receipt) => {
    const year = getReceiptDate(receipt).getFullYear()
    const items: ActivityListItem[] = []
    if (showYearLabels && year !== previousYear) items.push({ type: "year", year })
    previousYear = year
    items.push({ type: "receipt", receipt })
    return items
  })

  // Keep chrome (header + Activity/Signals tabs) visible while lists load;
  // only block the shell during the initial auth check.
  if (isCheckingAuth) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-background p-4">
        <Spinner className="size-8" />
      </main>
    )
  }

  return (
    <main
      onDrop={handleDrop}
      onDragOver={handleDragOver}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      className="relative flex h-dvh flex-col overflow-hidden bg-background transition-colors"
    >

      {/* Full-screen drag-and-drop overlay */}
      {isDragging && (
        <div className="pointer-events-none fixed inset-4 z-[100] flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-border bg-muted">
          <div className="flex flex-col items-center gap-4">
            <div className="flex size-16 items-center justify-center rounded-full bg-background">
              <Upload className="size-6 text-muted-foreground" />
            </div>
            <p className="text-xl font-medium text-foreground">Drop an Expense</p>
          </div>
        </div>
      )}

      {/* Header - the account button sits on the left, the logo is centered
          independent of the side buttons' widths, and the chats panel
          toggle sits on the right. */}
      {user && !(isMobile && mobileActiveTab === "camera") && (
        <header className="sticky top-0 z-10 shrink-0 pt-[env(safe-area-inset-top)]">
          <div className="relative mx-auto flex w-full max-w-3xl items-center justify-between px-4 py-4 sm:py-3">
            <div className="flex items-center gap-2">
              <NativeSlot id="header.account" group="header.leading" label="Account" symbol="person" onPress={() => navigate('/settings')}>
                <Button variant="ghost" size="sm" onClick={() => navigate('/settings')} aria-label="Account">
                  <User className="size-4" />
                </Button>
              </NativeSlot>
            </div>
            <div className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-2">
              <img
                src="/tabup-logo.svg"
                alt="Tab Up"
                draggable={false}
                className="pointer-events-none size-7 select-none [-webkit-touch-callout:none] dark:invert"
              />
            </div>
            <div className="flex items-center gap-2">
              <ChatsToggleButton
                enabled={!isCheckingAuth && !!user}
                open={chatsPanelOpen || assistant.open}
                onToggle={() => {
                  if (chatsPanelOpen || assistant.open) {
                    setChatsPanelOpen(false)
                    assistant.changeOpen(false)
                  } else {
                    setChatsPanelOpen(true)
                  }
                }}
              />
            </div>
          </div>
        </header>
      )}

      {/* Mobile Camera Tab - fullscreen inline camera. z-40 so it renders above
          the always-mounted mobile activity panel (z-30) below. */}
      {isMobile && mobileActiveTab === "camera" && (
        <div className="fixed inset-0 z-40 md:hidden flex flex-col">
          <CameraModal
            inline
            open={true}
            onClose={() => setMobileActiveTab("history")}
            onAdd={(files) => {
              addFilesToQueue(files)
              setMobileActiveTab("history")
            }}
          />
        </div>
      )}

      {/* Desktop layout - single centered column; flex-1 fills remaining
          viewport below the header so the scrollbar isn’t clipped. */}
      <div className="hidden min-h-0 flex-1 flex-col md:flex">
        {/* max-w-3xl only - horizontal padding lives on the inner column so
            content width matches Settings (single px-4 inset). */}
        <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-row">
          {/* Activity column - flex-1 so it shrinks/grows with the viewport */}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-t-2xl bg-background pt-2">
              {/* Sticky header for tabs and range / signal filters */}
              <div className={`shrink-0 bg-background transition-all duration-200 ${desktopActivityScrolled ? 'border-b border-border' : ''}`}>
                <div className="flex flex-col gap-3 px-4 py-2.5 pb-3">
                  <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                    <ActivityTabs value={activityView} onChange={setActivityView} />
                    {activityView === "activity" ? (
                      !(receipts.length === 0 && uploadQueue.length === 0) && (
                        <RangePill
                          value={activityRange}
                          onChange={setActivityRange}
                          total={formatCurrency(rangeTotal)}
                          filterCount={activeFilterCount}
                          onOpenFilters={() => setIsFilterOpen(true)}
                        />
                      )
                    ) : (
                      (monitors.length > 0 || pendingSignals.length > 0) && (
                        <PillTabs options={SIGNAL_FILTERS} value={signalFilter} onChange={setSignalFilter} aria-label="Signal type" slotGroup="signals.filter" />
                      )
                    )}
                  </div>
                  {activityView === "activity" && activeFilterChips.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2" aria-label="Active filters">
                      {activeFilterChips.map((chip) => (
                        <button
                          key={`${chip.kind}-${chip.value}`}
                          type="button"
                          onClick={() => setActivityFilters((current) => ({
                            ...current,
                            [chip.kind]: current[chip.kind].filter((entry) => entry !== chip.value),
                          }))}
                          aria-label={`Remove filter ${chip.label}`}
                          className="flex h-7 max-w-full items-center gap-1 rounded-full bg-muted pl-2.5 pr-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted/70"
                        >
                          <span className="truncate">{chip.label}</span>
                          <X aria-hidden className="size-3 shrink-0 text-muted-foreground" />
                        </button>
                      ))}
                      {activeFilterChips.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setActivityFilters(EMPTY_FILTERS)}
                          className="px-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                        >
                          Clear all
                        </button>
                      )}
                    </div>
                  )}
                  {activityView === "activity" && activityRange.preset === "custom" && !searchNeedle && (
                    <p className="text-xs text-muted-foreground">
                      Showing {formatRangeLabel(activityRange)}
                    </p>
                  )}
                </div>
              </div> {/* end sticky header */}

              {/* Scrollable content area */}
              <div
                className={cn(
                  "flex-1 min-h-0 overflow-y-auto px-4 pt-2 pb-6",
                  (activityView === "signals"
                    ? !isLoadingMonitors && monitors.length === 0 && pendingSignals.length === 0
                    : !isLoadingReceipts && receipts.length === 0 && uploadQueue.length === 0) && "flex flex-col"
                )}
                onScroll={(e) => setDesktopActivityScrolled(e.currentTarget.scrollTop > 0)}
              >
                {activityView === "signals" ? (
                  isLoadingMonitors && monitors.length === 0 && pendingSignals.length === 0 ? (
                    <SignalsListSkeleton />
                  ) : monitors.length === 0 && pendingSignals.length === 0 ? (
                    <EmptySignalsCards onAddSignal={() => setIsManualSignalOpen(true)} />
                  ) : (
                    <SignalsList
                      pendingSignals={pendingSignals}
                      updatingIds={updatingSignalIds}
                      activeSignals={searchedActiveSignals}
                      completedSignals={searchedCompletedSignals}
                      emptyMessage={signalsEmptyMessage}
                      onSelect={openSignal}
                      onDeleteRequest={setDeleteSignal}
                    />
                  )
                ) : (
                  <>
                    {/* Inline upload queue - shows above receipts when uploading */}
                    <InlineUploadQueue
                      items={uploadQueue}
                      processingReceipts={processingReceipts}
                      onDismiss={handleDismissUploadItem}
                      onClearCompleted={handleClearCompletedUploads}
                      onAbort={handleAbortUploadItem}
                      onDuplicateClick={(receiptId) => {
                        const receipt = receipts.find(r => r.id === receiptId)
                        if (receipt) setDuplicateModalReceipt(receipt)
                      }}
                      onDeleteReceipt={(receiptId) => {
                        const receipt = receipts.find(r => r.id === receiptId)
                        if (receipt) setDeleteReceipt(receipt)
                      }}
                    />
                    {isLoadingReceipts ? (
                      <ActivityListSkeleton />
                    ) : receipts.length === 0 && uploadQueue.length === 0 ? (
                      <EmptyExpensesCards onAddExpense={() => setIsFabOpen(true)} />
                    ) : listReceipts.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-12 text-center">
                        <p className="text-sm text-muted-foreground">
                          {searchNeedle
                            ? "No expenses found"
                            : "No expenses in this date range"}
                        </p>
                      </div>
                    ) : (
                      <ActivityReceiptList
                        items={listItems}
                        pendingDeleteId={deleteReceipt?.id ?? null}
                        onDelete={setDeleteReceipt}
                        onClick={(receipt) => navigate(`/receipt/${receipt.id}`)}
                        onDuplicateClick={setDuplicateModalReceipt}
                        getImageUrl={getImageUrl}
                        formatCurrency={formatCurrency}
                      />
                    )}
                    {receipts.length > 0 && listReceipts.length > 0 && (
                      <p className="mt-4 text-sm text-muted-foreground">
                        Showing {listReceipts.length} of {receipts.length} expense{receipts.length !== 1 ? "s" : ""}
                      </p>
                    )}
                  </>
                )}
              </div>
            </div>
          </div> {/* end activity column */}
        </div> {/* end inner flex row */}
      </div> {/* end desktop layout */}

      {/* Mobile: Activity list - always visible, full-height below the header.
          top + bottom (no fixed height) so the scrollbar isn’t clipped by 100vh. */}
      <div className="fixed bottom-0 left-0 right-0 top-[calc(72px+env(safe-area-inset-top))] z-30 flex min-h-0 flex-col overflow-hidden rounded-t-2xl bg-background md:hidden">
        {/* Sticky header */}
        <div className={`shrink-0 bg-background transition-all duration-200 ${mobileHistoryScrolled ? 'border-b border-border' : ''}`}>
          <div className="flex flex-col gap-3 px-4 pt-1 pb-4">
            <div className="flex flex-col gap-3">
              <ActivityTabs value={activityView} onChange={setActivityView} />
              {activityView === "activity" ? (
                !(receipts.length === 0 && uploadQueue.length === 0) && (
                  <RangePill
                    value={activityRange}
                    onChange={setActivityRange}
                    total={formatCurrency(rangeTotal)}
                    filterCount={activeFilterCount}
                    onOpenFilters={() => setIsFilterOpen(true)}
                  />
                )
              ) : (
                (monitors.length > 0 || pendingSignals.length > 0) && (
                  <PillTabs options={SIGNAL_FILTERS} value={signalFilter} onChange={setSignalFilter} aria-label="Signal type" slotGroup="signals.filter" />
                )
              )}
            </div>
            {activityView === "activity" && activeFilterChips.length > 0 && (
              <div className="flex flex-wrap items-center gap-2" aria-label="Active filters">
                {activeFilterChips.map((chip) => (
                  <button
                    key={`${chip.kind}-${chip.value}`}
                    type="button"
                    onClick={() => setActivityFilters((current) => ({
                      ...current,
                      [chip.kind]: current[chip.kind].filter((entry) => entry !== chip.value),
                    }))}
                    aria-label={`Remove filter ${chip.label}`}
                    className="flex h-7 max-w-full items-center gap-1 rounded-full bg-muted pl-2.5 pr-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted/70"
                  >
                    <span className="truncate">{chip.label}</span>
                    <X aria-hidden className="size-3 shrink-0 text-muted-foreground" />
                  </button>
                ))}
                {activeFilterChips.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setActivityFilters(EMPTY_FILTERS)}
                    className="px-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                  >
                    Clear all
                  </button>
                )}
              </div>
            )}
            {activityView === "activity" && activityRange.preset === "custom" && !searchNeedle && (
              <p className="text-xs text-muted-foreground">
                Showing {formatRangeLabel(activityRange)}
              </p>
            )}
          </div>
        </div>

        {/* Scrollable content - FAB clearance: bottom inset matches the
            launcher, then 52px for the pill, then 1.5rem breathing room so
            the “Showing N of M” line sits clearly above the controls. */}
        <div
          className={cn(
            "flex-1 min-h-0 overflow-y-auto px-4 pt-2 pb-[calc(max(0.75rem,env(safe-area-inset-bottom))+0.375rem+52px+1.5rem)]",
            (activityView === "signals"
              ? !isLoadingMonitors && monitors.length === 0 && pendingSignals.length === 0
              : !isLoadingReceipts && receipts.length === 0 && uploadQueue.length === 0) && "flex flex-col"
          )}
          onScroll={(e) => setMobileHistoryScrolled(e.currentTarget.scrollTop > 0)}
        >
          {activityView === "signals" ? (
            isLoadingMonitors && monitors.length === 0 && pendingSignals.length === 0 ? (
              <SignalsListSkeleton />
            ) : monitors.length === 0 && pendingSignals.length === 0 ? (
              <EmptySignalsCards onAddSignal={() => setIsManualSignalOpen(true)} />
            ) : (
              <SignalsList
                pendingSignals={pendingSignals}
                updatingIds={updatingSignalIds}
                activeSignals={searchedActiveSignals}
                completedSignals={searchedCompletedSignals}
                emptyMessage={signalsEmptyMessage}
                onSelect={openSignal}
                onDeleteRequest={setDeleteSignal}
              />
            )
          ) : (
            <>
              <InlineUploadQueue
                items={uploadQueue}
                processingReceipts={processingReceipts}
                onDismiss={handleDismissUploadItem}
                onClearCompleted={handleClearCompletedUploads}
                onAbort={handleAbortUploadItem}
                onDuplicateClick={(receiptId) => {
                  const receipt = receipts.find(r => r.id === receiptId)
                  if (receipt) setDuplicateModalReceipt(receipt)
                }}
                onDeleteReceipt={(receiptId) => {
                  const receipt = receipts.find(r => r.id === receiptId)
                  if (receipt) setDeleteReceipt(receipt)
                }}
              />
              {isLoadingReceipts ? (
                <ActivityListSkeleton />
              ) : receipts.length === 0 && uploadQueue.length === 0 ? (
                <EmptyExpensesCards onAddExpense={() => setIsFabOpen(true)} />
              ) : listReceipts.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-center">
                  <p className="text-sm text-muted-foreground">
                    {searchNeedle
                      ? "No expenses found"
                      : "No expenses in this date range"}
                  </p>
                </div>
              ) : (
                <ActivityReceiptList
                  items={listItems}
                  pendingDeleteId={deleteReceipt?.id ?? null}
                  onDelete={setDeleteReceipt}
                  onClick={(receipt) => navigate(`/receipt/${receipt.id}`)}
                  onDuplicateClick={setDuplicateModalReceipt}
                  getImageUrl={getImageUrl}
                  formatCurrency={formatCurrency}
                />
              )}
              {receipts.length > 0 && listReceipts.length > 0 && (
                <p className="mt-4 text-sm text-muted-foreground">
                  Showing {listReceipts.length} of {receipts.length} expense{receipts.length !== 1 ? "s" : ""}
                </p>
              )}
            </>
          )}
        </div>
      </div>

      <ActivityFilterDialog
        open={isFilterOpen}
        onOpenChange={setIsFilterOpen}
        value={activityFilters}
        sortBy={sortBy}
        onApply={(filters, nextSort) => {
          setActivityFilters(filters)
          if (nextSort !== sortBy) {
            setSortBy(nextSort)
            setSortOrder("desc")
          }
        }}
        groups={groups}
        vendorOptions={filterOptions.vendors}
        tagOptions={filterOptions.tags}
        hasUngrouped={hasUngroupedReceipts}
      />

      {/* Mobile FAB sheet */}
      <ResponsiveDialog open={isFabOpen} onOpenChange={(open) => {
        if (!creatingEntryType) setIsFabOpen(open)
      }}>
        <ResponsiveDialogContent height="tall">
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>Add Expense</ResponsiveDialogTitle>
          </ResponsiveDialogHeader>
          <ResponsiveDialogBody>
            <div className="flex flex-col gap-3">
              {/* Upload */}
              <label className="cursor-pointer block">
                <input
                  type="file"
                  accept={ACCEPTED_FILE_TYPES.join(",")}
                  onChange={(e) => { setIsFabOpen(false); handleFileInput(e) }}
                  multiple
                  className="hidden"
                />
                <div className="flex items-center gap-3 px-4 py-3 rounded-lg border border-border transition-colors hover:bg-muted/30">
                  <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted">
                    <Upload className="size-4 text-muted-foreground" />
                  </div>
                  <p className="text-sm">Upload</p>
                </div>
              </label>

              {/* Manual Entry */}
              <button
                disabled={!!creatingEntryType}
                onClick={async () => {
                  setCreatingEntryType("regular")
                  const user = auth.currentUser;
                  if (!user) return;
                  const token = await user.getIdToken()
                  if (!token) return
                  try {
                    const res = await fetch("/api/receipts/manual", {
                      method: "POST",
                      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "X-Receiptly-Client": "web" },
                      body: JSON.stringify({ vendorName: "New Entry", tags: ["Manual Entry"] }),
                    })
                    if (!res.ok) throw new Error("Failed to create entry")
                    const data = await res.json()
                    if (data.receipt) addReceiptToList(data.receipt)
                    setIsFabOpen(false)
                    setCreatingEntryType(null)
                    navigate(`/receipt/${data.receipt.id}`)
                  } catch (err) {
                    console.error(err)
                    setCreatingEntryType(null)
                  }
                }}
                className="w-full flex items-center gap-3 px-4 py-4 text-left rounded-lg border border-border transition-colors hover:bg-muted/30 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted">
                  {creatingEntryType === "regular" ? (
                    <Loader2 className="size-4 animate-spin text-primary" />
                  ) : (
                    <PenLine className="size-4 text-muted-foreground" />
                  )}
                </div>
                <p className="text-sm">Manual Entry</p>
              </button>

              {/* Mileage */}
              <button
                disabled={!!creatingEntryType}
                onClick={async () => {
                  setCreatingEntryType("mileage")
                  const user = auth.currentUser;
                  if (!user) return;
                  const token = await user.getIdToken()
                  if (!token) return
                  try {
                    const res = await fetch("/api/receipts/manual", {
                      method: "POST",
                      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "X-Receiptly-Client": "web" },
                      body: JSON.stringify({ vendorName: "New Trip", tags: ["Mileage Entry"] }),
                    })
                    if (!res.ok) throw new Error("Failed to create entry")
                    const data = await res.json()
                    if (data.receipt) addReceiptToList(data.receipt)
                    setIsFabOpen(false)
                    setCreatingEntryType(null)
                    navigate(`/receipt/${data.receipt.id}`)
                  } catch (err) {
                    console.error(err)
                    setCreatingEntryType(null)
                  }
                }}
                className="w-full flex items-center gap-3 px-4 py-4 text-left rounded-lg border border-border transition-colors hover:bg-muted/30 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted">
                  {creatingEntryType === "mileage" ? (
                    <Loader2 className="size-4 animate-spin text-primary" />
                  ) : (
                    <Car className="size-4 text-muted-foreground" />
                  )}
                </div>
                <p className="text-sm">Mileage</p>
              </button>
            </div>

            {/* OR SUBMIT EXPENSES TO */}
            {(twilioPhone || inboundEmail || contactsLoading) && (
              <div className="flex flex-col gap-2">
                <div className="flex items-center gap-2 px-1 py-1">
                  <div className="h-px flex-1 bg-border" />
                  <p className="shrink-0 text-xs font-normal uppercase tracking-wider text-muted-foreground/85">
                    OR SUBMIT EXPENSES TO
                  </p>
                  <div className="h-px flex-1 bg-border" />
                </div>
                {/* Combined Send To Options Box */}
                <div className="overflow-hidden rounded-lg border border-border divide-y divide-border">
                  {contactsLoading ? (
                    <>
                      <div className="flex items-center gap-3 px-3 py-2.5">
                        <div className="size-7 animate-pulse rounded-full bg-muted" />
                        <div className="h-4 flex-1 animate-pulse rounded bg-muted" />
                      </div>
                      <div className="flex items-center gap-3 px-3 py-2.5">
                        <div className="size-7 animate-pulse rounded-full bg-muted" />
                        <div className="h-4 flex-1 animate-pulse rounded bg-muted" />
                      </div>
                    </>
                  ) : (
                    <>
                      {twilioPhone && (
                        <button
                          onClick={() => {
                            navigator.clipboard.writeText(twilioPhone)
                            setJustCopied('phone')
                            setTimeout(() => setJustCopied(null), 2000)
                          }}
                          className="group flex w-full items-center gap-3 px-3 py-2.5 transition-colors hover:bg-muted/30"
                        >
                          <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted">
                            <MessageSquare className="size-3.5 text-muted-foreground" />
                          </div>
                          <div className="min-w-0 flex-1 text-left">
                            <p className="text-sm font-medium tabular-nums">{twilioPhone.replace(/(\+1)(\d{3})(\d{3})(\d{4})/, '$1 ($2) $3-$4')}</p>
                          </div>
                          {justCopied === 'phone' ? (
                            <CheckCircle2 className="size-3.5 shrink-0 text-success" />
                          ) : (
                            <Copy className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                          )}
                        </button>
                      )}
                      {inboundEmail && (
                        <button
                          onClick={() => {
                            navigator.clipboard.writeText(inboundEmail)
                            setJustCopied('email')
                            setTimeout(() => setJustCopied(null), 2000)
                          }}
                          className="group flex w-full items-center gap-3 px-3 py-2.5 transition-colors hover:bg-muted/30"
                        >
                          <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted">
                            <Mail className="size-3.5 text-muted-foreground" />
                          </div>
                          <div className="min-w-0 flex-1 text-left">
                            <p className="truncate text-sm font-medium">{inboundEmail}</p>
                          </div>
                          {justCopied === 'email' ? (
                            <CheckCircle2 className="size-3.5 shrink-0 text-success" />
                          ) : (
                            <Copy className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                          )}
                        </button>
                      )}
                    </>
                  )}
                </div>

                {/* Add to Contacts - Separate tertiary button */}
                {!contactsLoading && (twilioPhone || inboundEmail) && (
                  <Button
                    variant="ghost"
                    onClick={downloadVCard}
                    className="w-full"
                  >
                    Add to Contacts
                  </Button>
                )}
              </div>
            )}
          </ResponsiveDialogBody>
        </ResponsiveDialogContent>
      </ResponsiveDialog>

      {/* Manual signal create - the primary path for setting up a signal */}
      <ManualSignalEditor
        open={isManualSignalOpen}
        onOpenChange={setIsManualSignalOpen}
        mode="create"
        onSaved={() => revalidateMonitors()}
        onAskAI={() => {
          setIsManualSignalOpen(false)
          startSignalViaAssistantRef.current()
        }}
      />

      {/* Manual Entry Type Selection Modal */}
      <ResponsiveDialog open={isTypeSelectOpen} onOpenChange={(open) => {
        if (!creatingEntryType) setIsTypeSelectOpen(open)
      }}>
        <ResponsiveDialogContent>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>New Entry</ResponsiveDialogTitle>
          </ResponsiveDialogHeader>
          <ResponsiveDialogBody>
            {/* Regular Entry */}
            <button
              disabled={!!creatingEntryType}
              onClick={async () => {
                setCreatingEntryType("regular")
                const user = auth.currentUser;
                if (!user) return;
                const token = await user.getIdToken()
                if (!token) return
                try {
                  const res = await fetch("/api/receipts/manual", {
                    method: "POST",
                    headers: {
                      "Content-Type": "application/json",
                      Authorization: `Bearer ${token}`,
                      "X-Receiptly-Client": "web",
                    },
                    body: JSON.stringify({
                      vendorName: "New Entry",
                      tags: ["Manual Entry"],
                    }),
                  })
                  if (!res.ok) throw new Error("Failed to create entry")
                  const data = await res.json()
                  // Add the new receipt to the list immediately
                  if (data.receipt) {
                    addReceiptToList(data.receipt)
                  }
                  setIsTypeSelectOpen(false)
                  setCreatingEntryType(null)
                  navigate(`/receipt/${data.receipt.id}`)
                } catch (err) {
                  console.error(err)
                  setCreatingEntryType(null)
                }
              }}
              className="flex items-center gap-3 rounded-lg border border-border px-3 py-2.5 text-left transition-colors hover:bg-muted/50 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted">
                {creatingEntryType === "regular" ? (
                  <Loader2 className="size-4 animate-spin text-primary" />
                ) : (
                  <PenLine className="size-4 text-muted-foreground" />
                )}
              </div>
              <div>
                <p className="font-medium text-sm">Regular Entry</p>
                <p className="text-xs text-muted-foreground">Expenses, purchases, etc.</p>
              </div>
            </button>

            {/* Mileage Entry */}
            <button
              disabled={!!creatingEntryType}
              onClick={async () => {
                setCreatingEntryType("mileage")
                const user = auth.currentUser;
                if (!user) return;
                const token = await user.getIdToken()
                if (!token) return
                try {
                  const res = await fetch("/api/receipts/manual", {
                    method: "POST",
                    headers: {
                      "Content-Type": "application/json",
                      Authorization: `Bearer ${token}`,
                      "X-Receiptly-Client": "web",
                    },
                    body: JSON.stringify({
                      vendorName: "New Trip",
                      tags: ["Mileage Entry"],
                    }),
                  })
                  if (!res.ok) throw new Error("Failed to create entry")
                  const data = await res.json()
                  // Add the new receipt to the list immediately
                  if (data.receipt) {
                    addReceiptToList(data.receipt)
                  }
                  setIsTypeSelectOpen(false)
                  setCreatingEntryType(null)
                  navigate(`/receipt/${data.receipt.id}`)
                } catch (err) {
                  console.error(err)
                  setCreatingEntryType(null)
                }
              }}
              className="flex items-center gap-3 rounded-lg border border-border px-3 py-2.5 text-left transition-colors hover:bg-muted/50 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted">
                {creatingEntryType === "mileage" ? (
                  <Loader2 className="size-4 animate-spin text-primary" />
                ) : (
                  <Car className="size-4 text-muted-foreground" />
                )}
              </div>
              <div>
                <p className="font-medium text-sm">Mileage Entry</p>
                <p className="text-xs text-muted-foreground">Track trips via IRS rate</p>
              </div>
            </button>
          </ResponsiveDialogBody>
        </ResponsiveDialogContent>
      </ResponsiveDialog>

      {/* Duplicate Comparison Modal */}
      {duplicateModalReceipt && (() => {
        const original = duplicateModalOriginal
        const flagged = duplicateModalReceipt as unknown as ReceiptRecord



        return (
          <div className="fixed inset-0 z-50 flex flex-col bg-background">
            {/* Fixed header */}
            <header className="sticky top-0 z-10 shrink-0 border-b bg-background pt-[env(safe-area-inset-top)]">
              <div className="mx-auto flex max-w-6xl items-center justify-between px-4 h-14">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center justify-center size-6 rounded-full bg-destructive/10 shrink-0">
                    <Copy className="size-3.5 text-destructive" />
                  </span>
                  <span className="text-base font-semibold">Potential Duplicate</span>
                </div>
                <NativeSlot id="duplicate.close" group="duplicate.header.trailing" label="Close" symbol="xmark" onPress={() => setDuplicateModalReceipt(null)}>
                  <Button variant="ghost" size="icon" onClick={() => setDuplicateModalReceipt(null)} aria-label="Close">
                    <X className="size-4" />
                  </Button>
                </NativeSlot>
              </div>
            </header>

            {/* Scrollable content */}
            <div className="flex-1 overflow-y-auto flex flex-col">
              <div className="mx-auto max-w-6xl w-full px-4 py-6 space-y-4 flex flex-col flex-1">
                {flagged.duplicate_reason && (
                  <div className="rounded-lg border bg-muted/40 px-3 py-2.5 shrink-0">
                    <p className="text-sm text-muted-foreground">{flagged.duplicate_reason}</p>
                  </div>
                )}

                {/* Two-card comparison - shared across all breakpoints */}
                {(() => {
                  const isDiff = (a: unknown, b: unknown) => a !== b

                  const ReceiptCompareCard = ({ receipt: r, label, isDestructive }: { receipt: ReceiptRecord, label: string, isDestructive?: boolean }) => (
                    <div className={`flex flex-col gap-4 rounded-xl border p-4 ${isDestructive ? 'border-destructive/30 bg-destructive/[0.02]' : ''}`}>
                      {/* Card header */}
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</span>
                        {isDestructive && (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-destructive">
                            <Copy className="size-3" /> Flagged
                          </span>
                        )}
                      </div>

                      {/* Thumbnail */}
                      {isHtmlEmailReceipt(r) ? (
                        <div className="flex w-full items-center gap-3 rounded-xl border border-border bg-background p-2">
                          <div className="size-16 shrink-0 overflow-hidden rounded-lg border border-border bg-muted/20 flex items-center justify-center">
                            <Mail className="size-6 text-muted-foreground" />
                          </div>
                          <p className="text-sm font-medium">Forwarded Email</p>
                        </div>
                      ) : isTextOnlySmsReceipt(r) ? (
                        <div className="flex w-full items-center gap-3 rounded-xl border border-border bg-background p-2">
                          <div className="size-16 shrink-0 overflow-hidden rounded-lg border border-border bg-muted/20 flex items-center justify-center">
                            <MessageSquare className="size-6 text-muted-foreground" />
                          </div>
                          <p className="text-sm font-medium">SMS Entry</p>
                        </div>
                      ) : !isTextOnlySmsReceipt(r) && r.image_pathname && !r.image_pathname.startsWith('manual/') ? (
                        <button
                          onClick={() => {
                            setLightboxUrl(getImageUrl(r.image_pathname!))
                            setLightboxPathname(r.image_pathname!)
                          }}
                          aria-label="View expense fullscreen"
                          className="flex w-full items-center gap-3 rounded-xl border border-border bg-background p-2 transition-colors hover:bg-muted/30"
                        >
                          <div className="size-16 shrink-0 overflow-hidden rounded-lg border border-border bg-muted/20 flex items-center justify-center">
                            <ExpenseFileThumb pathname={r.image_pathname} thumbnailUrl={r.thumbnail_url} />
                          </div>
                          <div className="min-w-0 flex-1 text-left">
                            <p className="text-sm font-medium">{isPdfFile(r.image_pathname) ? 'PDF Document' : 'Expense Image'}</p>
                          </div>
                          <Maximize2 className="size-4 shrink-0 text-muted-foreground" />
                        </button>
                      ) : !isTextOnlySmsReceipt(r) ? (
                        <div className="flex w-full items-center gap-3 rounded-xl border border-dashed border-border bg-background p-2">
                          <div className="inline-flex size-16 shrink-0 items-center justify-center rounded-lg border border-dashed border-border bg-muted/20 text-muted-foreground">
                            <PenLine className="size-5" />
                          </div>
                          <p className="text-sm font-medium text-muted-foreground">Manual entry</p>
                        </div>
                      ) : null}

                      {/* Fields */}
                      <div className="space-y-3">
                        <div>
                          <label className="mb-1.5 block text-sm font-medium text-muted-foreground">Vendor</label>
                          <div className={`border-input flex h-9 w-full items-center rounded-lg border bg-transparent px-3 py-1 text-base md:text-sm ${original && isDiff(original.vendor_name, flagged.vendor_name) ? 'border-warning/40 bg-warning/10' : ''}`}>
                            {r.vendor_name || <span className="text-muted-foreground">-</span>}
                          </div>
                        </div>
                        <div>
                          <label className="mb-1.5 block text-sm font-medium text-muted-foreground">Added via</label>
                          <div className={`border-input flex h-9 w-full items-center rounded-lg border bg-transparent px-3 py-1 text-base md:text-sm ${original && isDiff(original.source, flagged.source) ? 'border-warning/40 bg-warning/10' : ''}`}>
                            {getReceiptSourceLabel(r.source)}
                          </div>
                        </div>
                        <div>
                          <label className="mb-1.5 block text-sm font-medium text-muted-foreground">Date</label>
                          <div className={`border-input flex h-9 w-full items-center rounded-lg border bg-transparent px-3 py-1 text-base md:text-sm ${original && isDiff(original.receipt_date, flagged.receipt_date) ? 'border-warning/40 bg-warning/10' : ''}`}>
                            {r.receipt_date ? format(parseLocalDate(r.receipt_date), 'MMM d, yyyy') : <span className="text-muted-foreground">-</span>}
                          </div>
                        </div>
                        <div>
                          <label className="mb-1.5 block text-sm font-medium text-muted-foreground">Total Amount</label>
                          <div className={`border-input flex h-9 w-full items-center rounded-lg border bg-transparent px-3 py-1 text-base font-semibold md:text-sm ${original && isDiff(original.total_amount, flagged.total_amount) ? 'border-warning/40 bg-warning/10' : ''}`}>
                            {r.total_amount != null ? formatCurrency(r.total_amount) : <span className="font-normal text-muted-foreground">-</span>}
                          </div>
                        </div>
                        {(original?.group_name || flagged.group_name) && (
                          <div>
                            <label className="mb-1.5 block text-sm font-medium text-muted-foreground">Group</label>
                            <div className={`border-input flex h-9 w-full items-center rounded-lg border bg-transparent px-3 py-1 text-base md:text-sm ${original && isDiff(original.group_name, flagged.group_name) ? 'border-warning/40 bg-warning/10' : ''}`}>
                              {r.group_name || <span className="text-muted-foreground">-</span>}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )

                  return (
                    <div className="grid gap-4 sm:grid-cols-2">
                      {original ? (
                        <>
                          <ReceiptCompareCard receipt={original} label="Original" />
                          <ReceiptCompareCard receipt={flagged} label="Duplicate" isDestructive />
                        </>
                      ) : (
                        <div className="sm:col-span-2">
                          <ReceiptCompareCard receipt={flagged} label="Flagged Expense" isDestructive />
                        </div>
                      )}
                    </div>
                  )
                })()}
              </div>
            </div>

            {/* Fixed footer */}
            <div className="border-t bg-background shrink-0" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
              <div className="mx-auto max-w-6xl px-4 py-3 flex flex-row justify-end gap-2">
                <NativeSlot
                  id="duplicate.keep"
                  group="duplicate.footer"
                  label="Keep"
                  onPress={async () => {
                    await handleKeepReceipt(flagged)
                    setDuplicateModalReceipt(null)
                  }}
                >
                  <Button
                    variant="outline"
                    size="sm"
                    className="flex-1 sm:flex-none"
                    onClick={async () => {
                      await handleKeepReceipt(flagged)
                      setDuplicateModalReceipt(null)
                    }}
                  >
                    Keep
                  </Button>
                </NativeSlot>
                <NativeSlot
                  id="duplicate.delete"
                  group="duplicate.footer"
                  order={1}
                  label="Delete Duplicate"
                  onPress={() => {
                    setDuplicateModalReceipt(null)
                    setDeleteReceipt(flagged)
                  }}
                >
                  <Button
                    variant="destructive"
                    size="sm"
                    className="flex-1 sm:flex-none"
                    onClick={() => {
                      setDuplicateModalReceipt(null)
                      setDeleteReceipt(flagged)
                    }}
                  >
                    Delete Duplicate
                  </Button>
                </NativeSlot>
              </div>
            </div>
          </div>
        )
      })()}

      {/* Camera modal */}
      <CameraModal
        open={isCameraOpen}
        onClose={() => setIsCameraOpen(false)}
        onAdd={(files) => addFilesToQueue(files)}
      />

      {/* Expense image lightbox */}
      {lightboxUrl && (
        <div className="fixed inset-0 z-[60] flex flex-col bg-background" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
          <div className="flex items-center justify-end p-4">
            <NativeSlot
              id="lightbox.close"
              group="lightbox.header.trailing"
              label="Close"
              symbol="xmark"
              onPress={() => {
                setLightboxUrl(null)
                setLightboxPathname(null)
              }}
            >
              <Button
                variant="ghost"
                size="icon"
                onClick={() => {
                  setLightboxUrl(null)
                  setLightboxPathname(null)
                }}
                aria-label="Close fullscreen"
              >
                <X className="size-4" />
              </Button>
            </NativeSlot>
          </div>
          {lightboxPathname && isPdfFile(lightboxPathname) ? (
            <PdfViewer
              pdfUrl={lightboxUrl}
              className="flex-1"
              fullHeight
              showControls
              slotGroup="lightbox.controls"
            />
          ) : (
            <div className="flex flex-1 items-center justify-center overflow-hidden px-4 pb-8">
              <img
                src={lightboxUrl}
                alt="Expense fullscreen"
                className="max-h-full max-w-full border border-border rounded-lg object-contain"
              />
            </div>
          )}
        </div>
      )}

      <AlertDialog open={!!deleteReceipt} onOpenChange={() => setDeleteReceipt(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Expense?</AlertDialogTitle>
            <AlertDialogDescription>
              This will move the expense from {deleteReceipt?.vendor_name || "Unknown"} to Recently Deleted. It will be permanently deleted after 15 days.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deleteSignal} onOpenChange={() => setDeleteSignal(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Signal?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently remove &quot;{deleteSignal?.name}&quot;. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeletingSignal}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteSignal}
              disabled={isDeletingSignal}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isDeletingSignal ? <Spinner className="mr-2 size-4" /> : null}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <FloatingSearchBar
        open={isSearchOpen}
        query={searchQuery}
        onQueryChange={setSearchQuery}
        onClose={() => setIsSearchOpen(false)}
        onDeepSearch={runDeepSearch}
        deepSearchActive={semanticIds !== null}
        isSearching={isSemanticSearching}
        placeholder={activityView === "signals" ? "Search signals..." : "Search expenses..."}
      />
    </main>
  )
}

// Wrap the page with Suspense to handle useSearchParams during static generation
export default function ReceiptParserPage() {
  return (
    <Suspense fallback={
      <main className="min-h-screen bg-background flex items-center justify-center">
        <Spinner className="size-8" />
      </main>
    }>
      <ReceiptParserPageContent />
    </Suspense>
  )
}
