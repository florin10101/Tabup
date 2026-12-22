
import { useState, useEffect, useRef, useCallback, useMemo } from "react"
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { format } from "date-fns"
import { ArrowLeft, Download, Trash2, Check, X, Plus, CalendarIcon, Navigation, Upload, Loader2, Maximize2, ZoomIn, ZoomOut, RotateCcw, MessageSquare, Sparkles, MapPin } from "lucide-react"
import { ReceiptThumbnail, receiptThumbnailKind, RECEIPT_CARD_CLASSES } from "@/components/receipt-card-content"
import { PagePager } from "@/components/page-pager"
import { DatePickerDialog } from "@/components/ui/date-picker-dialog"
import { Button } from "@/components/ui/button"
import { NativeSlot, NativeSlotGroup } from "@/components/native/native-slot"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Checkbox } from "@/components/ui/checkbox"
import { Spinner } from "@/components/ui/spinner"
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
import { toast } from "sonner"
import { auth } from "@/lib/firebase"
import { revalidateMonitors } from "@/lib/monitors/use-monitors"
import { commitDeletedReceipt, removeReceiptFromLists, restoreReceiptInLists } from "@/lib/assistant/receipt-sync"
import {
  fetchIrsRates,
  findIrsRate,
  formatIrsRateNote,
  formatIrsRatePreview,
  getDefaultIrsRate,
  getIrsRateForDate,
  matchIrsRate,
  type IrsMileageRate,
} from "@/lib/irs-rates"
import { AddressAutocomplete, calculateDrivingDistance, geocodeAddress } from "@/components/address-autocomplete"
import { MileageMap } from "@/components/mileage-map"
import { ReceiptBreakdown } from "@/components/receipt-breakdown"
import { LineItem, TaxLine, normalizeTaxLines, sumTaxLines } from "@/lib/receipt-schema"
import { PdfViewer } from "@/components/pdf-viewer"
import { EmailPreviewFrame } from "@/components/email-preview-frame"
import { ReturnInstructions } from "@/components/monitors/return-instructions"
import { ExpenseTagsDialog } from "@/components/monitors/expense-tags-dialog"
import { ExpenseGroupDialog } from "@/components/monitors/expense-group-dialog"
import { rankTagSuggestions, type TaggedExpense } from "@/lib/monitors/tag-suggestions"
import { useAssistantContext, useReportFooterInset } from "@/lib/assistant/assistant-provider"
import { useScrollEdges } from "@/hooks/use-scroll-edges"
import { subscribeToReceiptChanges } from "@/lib/assistant/receipt-sync"
import { cn } from "@/lib/utils"

interface ReceiptRecord {
  id: string
  vendor_name: string | null
  total_amount: number | null
  tags: string[]
  confidence: string | null
  image_pathname: string | null
  extra_pathnames?: string[] | null
  notes: string | null
  receipt_date: string | null
  group_id: string | null
  created_at: string
  line_items?: LineItem[] | null
  subtotal?: number | null
  tax_amount?: number | null
  tax_lines?: TaxLine[] | null
  tip_amount?: number | null
  source?: string | null
  email_html?: string | null
  email_body?: string | null
}

interface ReceiptGroup {
  id: string
  name: string
  color: string
}

const getImageUrl = (pathname: string | null | undefined) =>
  `/api/receipts/file?pathname=${encodeURIComponent(pathname ?? '')}`

// Check if file is a PDF
const isPdfFile = (pathname: string | null | undefined) => pathname?.toLowerCase().endsWith('.pdf')

const isTextOnlySmsReceipt = (receipt: Pick<ReceiptRecord, 'source' | 'image_pathname'>) => {
  const isSmsSource = ['sms-upload', 'mobile-upload', 'mobile-entry'].includes(receipt.source || '')
  return isSmsSource && (!receipt.image_pathname || receipt.image_pathname.startsWith('sms/'))
}

function wrapPlainTextAsHtml(text: string) {
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
  return `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:16px;font-family:system-ui,sans-serif;white-space:pre-wrap;word-wrap:break-word;color:#111;">${escaped}</body></html>`
}

function getReceiptEmailPreviewHtml(receipt: Pick<ReceiptRecord, 'email_html' | 'email_body'>) {
  if (receipt.email_html) return receipt.email_html
  if (receipt.email_body) return wrapPlainTextAsHtml(receipt.email_body)
  return ''
}

const isHtmlEmailReceipt = (receipt: Pick<ReceiptRecord, 'source' | 'email_html' | 'email_body'>) => {
  return receipt.source === 'email-entry' && !!getReceiptEmailPreviewHtml(receipt)
}

// Parse mileage notes string back into structured fields.
// Format may include optional user notes ahead of generated segments:
// "user note | from → to | X miles × $Y/mi (IRS YEAR) | (round trip from Z mi)"
function parseMileageNotes(notes: string | null): {
  tripFrom: string
  tripTo: string
  mileage: string
  irsYear: string
  rateValue: number | null
  isRoundTrip: boolean
  userNotes: string
} {
  const defaults = {
    tripFrom: "",
    tripTo: "",
    mileage: "",
    irsYear: "",
    rateValue: null as number | null,
    isRoundTrip: false,
    userNotes: "",
  }

  if (!notes) return defaults

  const parts = notes.split(" | ")
  const routePart = parts.find((part) => part.includes(" → ")) || ""
  const mileagePart = parts.find((part) => /[\d.]+\s*miles/.test(part)) || ""
  const roundTripPart = parts.find((part) => part.includes("round trip")) || ""

  // Parse from/to
  const arrowIdx = routePart.indexOf(" → ")
  const tripFrom = arrowIdx !== -1 ? routePart.slice(0, arrowIdx).trim() : ""
  const tripTo = arrowIdx !== -1 ? routePart.slice(arrowIdx + 3).trim() : ""

  // Parse miles, rate, and IRS year
  const milesMatch = mileagePart.match(/([\d.]+)\s*miles/)
  const yearMatch = mileagePart.match(/IRS\s*(\d{4})/)
  const rateMatch = mileagePart.match(/\$([\d.]+)\/mi/)
  const mileage = milesMatch ? milesMatch[1] : ""
  const irsYear = yearMatch ? yearMatch[1] : ""
  const rateValue = rateMatch ? parseFloat(rateMatch[1]) : null

  // Parse round trip - if present, the stored mileage is already doubled; we need the one-way value
  const isRoundTrip = roundTripPart.includes("round trip")
  const roundTripMilesMatch = roundTripPart.match(/from\s*([\d.]+)\s*mi/)
  const oneWayMileage = isRoundTrip && roundTripMilesMatch ? roundTripMilesMatch[1] : mileage

  // Anything that isn't a generated route/mileage/round-trip segment is the user's note
  const userNotes = parts
    .filter((part) => part !== routePart && part !== mileagePart && part !== roundTripPart)
    .join(" | ")
    .trim()

  return { tripFrom, tripTo, mileage: oneWayMileage, irsYear, rateValue, isRoundTrip, userNotes }
}

export function ReceiptDetail({
  id: idProp,
  embedded = false,
  onClose,
}: {
  id?: string
  /** Rendered as a side panel (e.g. beside a signal) instead of a full page. */
  embedded?: boolean
  onClose?: () => void
} = {}) {
  const params = useParams<{ id: string }>()
  const id = idProp ?? params.id
  const [searchParams] = useSearchParams()
  const fromDuplicate = searchParams.get('from') === 'duplicate'
  const duplicateId = searchParams.get('duplicateId') || id
  const navigate = useNavigate()
  const exit = () => (onClose ? onClose() : navigate('/'))
  const [scrollAreaHeight, setScrollAreaHeight] = useState(0)

  const [receipt, setReceipt] = useState<ReceiptRecord | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const [hasChanges, setHasChanges] = useState(false)

  // Detect mileage entry
  const [isMileageEntry, setIsMileageEntry] = useState(false)

  // Common fields
  const [vendorName, setVendorName] = useState("")
  const [description, setDescription] = useState("")
  const [totalAmount, setTotalAmount] = useState("")
  const [receiptDate, setReceiptDate] = useState<Date | undefined>(undefined)
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false)
  const [groupId, setGroupId] = useState<string | null>(null)
  const [tags, setTags] = useState<string[]>([])
  const [tagsOpen, setTagsOpen] = useState(false)
  const [taggedExpenses, setTaggedExpenses] = useState<TaggedExpense[]>([])
  const knownTags = useMemo(
    () => rankTagSuggestions(taggedExpenses, {
      expenseId: receipt?.id,
      vendorName: vendorName || receipt?.vendor_name,
      groupId,
    }),
    [taggedExpenses, receipt?.id, receipt?.vendor_name, vendorName, groupId],
  )

  // Line items fields (for non-mileage receipts)
  const [lineItems, setLineItems] = useState<LineItem[]>([])
  const [subtotal, setSubtotal] = useState<number | null>(null)
  const [taxAmount, setTaxAmount] = useState<number | null>(null)
  const [taxLines, setTaxLines] = useState<TaxLine[]>([])
  const [tipAmount, setTipAmount] = useState<number | null>(null)

  // Mileage-specific fields
  const [tripFrom, setTripFrom] = useState("")
  const [tripTo, setTripTo] = useState("")
  const [fromCoords, setFromCoords] = useState<{ lat: number; lon: number } | null>(null)
  const [toCoords, setToCoords] = useState<{ lat: number; lon: number } | null>(null)
  const [mileage, setMileage] = useState("")
  const [irsRates, setIrsRates] = useState<IrsMileageRate[]>([])
  const irsRatesRef = useRef<IrsMileageRate[]>([])
  const [irsRateId, setIrsRateId] = useState("")
  const [isRoundTrip, setIsRoundTrip] = useState(false)
  const [isCalculatingDistance, setIsCalculatingDistance] = useState(false)
  const [calculatedRoute, setCalculatedRoute] = useState<{ distance: number; duration: number; encodedPolyline?: string | null } | null>(null)

  // Groups for selector
  const [groups, setGroups] = useState<ReceiptGroup[]>([])
  const [isLoadingGroups, setIsLoadingGroups] = useState(true)
  const [groupOpen, setGroupOpen] = useState(false)

  // Report this page's own footer height so the floating assistant/add FABs
  // float above it instead of overlapping it.
  const footerRef = useReportFooterInset()
  const scrollEdges = useScrollEdges()
  // Embedded side panel uses a fixed preview. Full page sizes the preview to the
  // scroll area minus 16px top/bottom padding and the preview frame's 2px border.
  const previewHeight = embedded ? '55vh' : scrollAreaHeight ? `${scrollAreaHeight - 34}px` : 'calc(100dvh - 99px)'
  useEffect(() => {
    const el = scrollEdges.ref.current
    if (!el) return
    const observer = new ResizeObserver(() => setScrollAreaHeight(el.clientHeight))
    observer.observe(el)
    setScrollAreaHeight(el.clientHeight)
    return () => observer.disconnect()
  }, [scrollEdges.ref, isLoading, receipt])
  const { assistant } = useAssistantContext()
  const openAssistant = () => {
    assistant.changeOpen(true)
    requestAnimationFrame(() => assistant.textareaRef.current?.focus())
  }

  // Receipt image upload for manual entries
  const [isUploadingImage, setIsUploadingImage] = useState(false)
  const [isDraggingImage, setIsDraggingImage] = useState(false)
  const mobileFileInputRef = useRef<HTMLInputElement>(null)

  // Mobile fullscreen image viewer
  const [isImageFullscreen, setIsImageFullscreen] = useState(false)

  // Zoom state for fullscreen viewer
  const [zoomScale, setZoomScale] = useState(1)
  const [zoomPosition, setZoomPosition] = useState({ x: 0, y: 0 })
  const zoomContainerRef = useRef<HTMLDivElement>(null)
  const initialPinchDistance = useRef<number | null>(null)
  const initialPinchScale = useRef<number>(1)
  const lastTouchPosition = useRef<{ x: number; y: number } | null>(null)
  const isPanning = useRef(false)
  
  // Desktop mouse state
  const isMouseDragging = useRef(false)
  const lastMousePosition = useRef<{ x: number; y: number } | null>(null)

  // Desktop preview zoom state (separate from fullscreen)
  const [desktopZoomScale, setDesktopZoomScale] = useState(1)
  const [desktopZoomPosition, setDesktopZoomPosition] = useState({ x: 0, y: 0 })
  const isDesktopDragging = useRef(false)
  const lastDesktopMousePos = useRef<{ x: number; y: number } | null>(null)

  // Reset zoom when fullscreen closes
  useEffect(() => {
    if (!isImageFullscreen) {
      setZoomScale(1)
      setZoomPosition({ x: 0, y: 0 })
    }
  }, [isImageFullscreen])

  // Handle pinch zoom and pan gestures
  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      // Pinch start
      const touch1 = e.touches[0]
      const touch2 = e.touches[1]
      const distance = Math.hypot(touch2.clientX - touch1.clientX, touch2.clientY - touch1.clientY)
      initialPinchDistance.current = distance
      initialPinchScale.current = zoomScale
      isPanning.current = false
    } else if (e.touches.length === 1 && zoomScale > 1) {
      // Pan start (only when zoomed in)
      lastTouchPosition.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
      isPanning.current = true
    }
  }

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && initialPinchDistance.current !== null) {
      // Pinch zoom
      e.preventDefault()
      const touch1 = e.touches[0]
      const touch2 = e.touches[1]
      const distance = Math.hypot(touch2.clientX - touch1.clientX, touch2.clientY - touch1.clientY)
      const scale = Math.min(Math.max((distance / initialPinchDistance.current) * initialPinchScale.current, 1), 5)
      setZoomScale(scale)
      
      // Reset position when zooming back to 1
      if (scale <= 1.05) {
        setZoomPosition({ x: 0, y: 0 })
      }
    } else if (e.touches.length === 1 && isPanning.current && lastTouchPosition.current && zoomScale > 1) {
      // Pan
      e.preventDefault()
      const deltaX = e.touches[0].clientX - lastTouchPosition.current.x
      const deltaY = e.touches[0].clientY - lastTouchPosition.current.y
      lastTouchPosition.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
      
      // Limit panning based on zoom level
      const maxPan = (zoomScale - 1) * 150
      setZoomPosition(prev => ({
        x: Math.min(Math.max(prev.x + deltaX, -maxPan), maxPan),
        y: Math.min(Math.max(prev.y + deltaY, -maxPan), maxPan),
      }))
    }
  }

  const handleTouchEnd = () => {
    initialPinchDistance.current = null
    lastTouchPosition.current = null
    isPanning.current = false
  }

  // Desktop mouse handlers
  const handleMouseDown = (e: React.MouseEvent) => {
    if (zoomScale > 1) {
      isMouseDragging.current = true
      lastMousePosition.current = { x: e.clientX, y: e.clientY }
      e.preventDefault()
    }
  }

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isMouseDragging.current && lastMousePosition.current && zoomScale > 1) {
      const deltaX = e.clientX - lastMousePosition.current.x
      const deltaY = e.clientY - lastMousePosition.current.y
      lastMousePosition.current = { x: e.clientX, y: e.clientY }
      
      const maxPan = (zoomScale - 1) * 150
      setZoomPosition(prev => ({
        x: Math.min(Math.max(prev.x + deltaX, -maxPan), maxPan),
        y: Math.min(Math.max(prev.y + deltaY, -maxPan), maxPan),
      }))
    }
  }

  const handleMouseUp = () => {
    isMouseDragging.current = false
    lastMousePosition.current = null
  }

  const handleWheel = (e: React.WheelEvent) => {
    // Only zoom on pinch gesture (Ctrl+scroll / trackpad pinch)
    if (!e.ctrlKey) return
    
    e.preventDefault()
    const delta = e.deltaY > 0 ? -0.2 : 0.2
    const newScale = Math.min(Math.max(zoomScale + delta, 1), 5)
    setZoomScale(newScale)
    
    if (newScale <= 1) {
      setZoomPosition({ x: 0, y: 0 })
    }
  }

  const handleZoomIn = () => {
    setZoomScale(prev => Math.min(prev + 0.5, 5))
  }

  const handleZoomOut = () => {
    const newScale = Math.max(zoomScale - 0.5, 1)
    setZoomScale(newScale)
    if (newScale <= 1) {
      setZoomPosition({ x: 0, y: 0 })
    }
  }

  const handleResetZoom = () => {
    setZoomScale(1)
    setZoomPosition({ x: 0, y: 0 })
  }

  // Desktop preview zoom handlers
  const handleDesktopMouseDown = (e: React.MouseEvent) => {
    if (desktopZoomScale > 1) {
      isDesktopDragging.current = true
      lastDesktopMousePos.current = { x: e.clientX, y: e.clientY }
      e.preventDefault()
    }
  }

  const handleDesktopMouseMove = (e: React.MouseEvent) => {
    if (isDesktopDragging.current && lastDesktopMousePos.current && desktopZoomScale > 1) {
      const deltaX = e.clientX - lastDesktopMousePos.current.x
      const deltaY = e.clientY - lastDesktopMousePos.current.y
      lastDesktopMousePos.current = { x: e.clientX, y: e.clientY }
      
      const maxPan = (desktopZoomScale - 1) * 150
      setDesktopZoomPosition(prev => ({
        x: Math.min(Math.max(prev.x + deltaX, -maxPan), maxPan),
        y: Math.min(Math.max(prev.y + deltaY, -maxPan), maxPan),
      }))
    }
  }

  const handleDesktopMouseUp = () => {
    isDesktopDragging.current = false
    lastDesktopMousePos.current = null
  }

  const handleDesktopWheel = (e: React.WheelEvent) => {
    // Only zoom on pinch gesture (Ctrl+scroll / trackpad pinch)
    if (!e.ctrlKey) return
    
    e.preventDefault()
    const delta = e.deltaY > 0 ? -0.2 : 0.2
    const newScale = Math.min(Math.max(desktopZoomScale + delta, 1), 5)
    setDesktopZoomScale(newScale)
    
    if (newScale <= 1) {
      setDesktopZoomPosition({ x: 0, y: 0 })
    }
  }

  const handleDesktopZoomIn = () => {
    setDesktopZoomScale(prev => Math.min(prev + 0.5, 5))
  }

  const handleDesktopZoomOut = () => {
    const newScale = Math.max(desktopZoomScale - 0.5, 1)
    setDesktopZoomScale(newScale)
    if (newScale <= 1) {
      setDesktopZoomPosition({ x: 0, y: 0 })
    }
  }

  const handleDesktopResetZoom = () => {
    setDesktopZoomScale(1)
    setDesktopZoomPosition({ x: 0, y: 0 })
  }

  // Expenses made from several photos: cover page first, then the rest.
  const [pageIndex, setPageIndex] = useState(0)
  const pagePathnames = receipt
    ? [receipt.image_pathname, ...(receipt.extra_pathnames ?? [])].filter(
        (pathname): pathname is string =>
          !!pathname && !pathname.startsWith('manual/') && !pathname.startsWith('sms/'),
      )
    : []
  const currentPagePathname =
    pagePathnames[Math.min(pageIndex, Math.max(pagePathnames.length - 1, 0))] || receipt?.image_pathname || ''

  const handlePageChange = (page: number) => {
    setPageIndex(Math.max(0, Math.min(page, pagePathnames.length - 1)))
    handleResetZoom()
    handleDesktopResetZoom()
  }

  const [isDownloading, setIsDownloading] = useState(false)
  const hasDownloadableFile =
    !!receipt && (isHtmlEmailReceipt(receipt) || pagePathnames.length > 0)

  const saveBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const handleDownload = async () => {
    if (!receipt || isDownloading) return
    setIsDownloading(true)
    try {
      const baseName =
        (vendorName || receipt.vendor_name || 'expense')
          .trim()
          .replace(/[^a-z0-9]+/gi, '-')
          .replace(/^-+|-+$/g, '')
          .toLowerCase() || 'expense'

      if (pagePathnames.length === 0 && isHtmlEmailReceipt(receipt)) {
        saveBlob(new Blob([getReceiptEmailPreviewHtml(receipt)], { type: 'text/html' }), `${baseName}.html`)
        return
      }

      for (let i = 0; i < pagePathnames.length; i++) {
        const pathname = pagePathnames[i]
        const response = await fetch(getImageUrl(pathname))
        if (!response.ok) throw new Error(`Download failed (${response.status})`)
        const blob = await response.blob()
        const extension = pathname.split('.').pop()?.toLowerCase() || 'jpg'
        const suffix = pagePathnames.length > 1 ? `-${i + 1}` : ''
        saveBlob(blob, `${baseName}${suffix}.${extension}`)
        if (i < pagePathnames.length - 1) await new Promise((resolve) => setTimeout(resolve, 300))
      }
    } catch (error) {
      console.error('Error downloading expense file:', error)
    } finally {
      setIsDownloading(false)
    }
  }

  // Computed mileage values
  const selectedIrsRate = findIrsRate(irsRates, irsRateId)
  const computedMileage = isRoundTrip ? (parseFloat(mileage) || 0) * 2 : parseFloat(mileage) || 0
  const computedReimbursement =
    computedMileage > 0 ? (computedMileage * (selectedIrsRate?.value ?? 0)).toFixed(2) : null

  const updateReceiptDate = (date: Date | undefined) => {
    setReceiptDate(date)
    if (!isMileageEntry || !date) return
    const matchingRate = getIrsRateForDate(irsRates, date)
    if (matchingRate) setIrsRateId(matchingRate.id)
  }

  const applyReceiptData = useCallback((receiptData: ReceiptRecord, loadedRates: IrsMileageRate[]) => {
    setReceipt(receiptData)

    const isMileage = (receiptData.tags || []).includes("Mileage Entry")
    setIsMileageEntry(isMileage)

    setVendorName(receiptData.vendor_name || "")
    setTotalAmount(receiptData.total_amount?.toString() || "")

    if (receiptData.receipt_date) {
      const [year, month, day] = receiptData.receipt_date.split('T')[0].split('-').map(Number)
      setReceiptDate(new Date(year, month - 1, day))
    } else {
      setReceiptDate(undefined)
    }
    setGroupId(receiptData.group_id || null)
    setTags(receiptData.tags || [])

    if (isMileage) {
      const parsed = parseMileageNotes(receiptData.notes)
      setTripFrom(parsed.tripFrom)
      setTripTo(parsed.tripTo)
      setMileage(parsed.mileage)
      // Prefer the IRS rate that covers the trip date (correct tax year/rate).
      setIrsRateId(
        getIrsRateForDate(loadedRates, receiptData.receipt_date)?.id
          ?? matchIrsRate(loadedRates, parsed, receiptData.receipt_date)?.id
          ?? getDefaultIrsRate(loadedRates)?.id
          ?? ""
      )
      setIsRoundTrip(parsed.isRoundTrip)
      setDescription(parsed.userNotes)
    } else {
      setDescription(receiptData.notes || "")
      const loadedTaxLines = normalizeTaxLines(receiptData.tax_lines)
      setLineItems(receiptData.line_items || [])
      setSubtotal(receiptData.subtotal ?? null)
      setTaxLines(loadedTaxLines)
      setTaxAmount(
        loadedTaxLines.length > 1
          ? sumTaxLines(loadedTaxLines)
          : (receiptData.tax_amount ?? (loadedTaxLines[0]?.amount ?? null))
      )
      setTipAmount(receiptData.tip_amount ?? null)
    }

    setHasChanges(false)
  }, [])

  const reloadReceipt = useCallback(async ({ silent = false }: { silent?: boolean } = {}) => {
    if (!id) return
    const user = auth.currentUser
    if (!user) {
      if (!silent) navigate('/auth/login')
      return
    }

    const token = await user.getIdToken()

    try {
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), 15000)

      const [response, loadedRates] = await Promise.all([
        fetch(`/api/receipts?id=${id}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        }),
        silent
          ? Promise.resolve(irsRatesRef.current)
          : fetchIrsRates(token).catch(() => [] as IrsMileageRate[]),
      ])

      clearTimeout(timeoutId)
      if (!silent) {
        irsRatesRef.current = loadedRates
        setIrsRates(loadedRates)
      }

      if (response.status === 401) {
        if (!silent) navigate('/auth/login')
        return
      }

      if (response.status === 404 || !response.ok) {
        if (!silent) navigate('/')
        // Assistant may have deleted the receipt mid-view.
        if (silent && (response.status === 404 || response.status === 403)) navigate('/')
        return
      }

      const data = await response.json()
      const receiptData = data.receipts?.[0] || data[0]
      if (!receiptData) {
        navigate('/')
        return
      }

      applyReceiptData(receiptData, silent ? irsRatesRef.current : loadedRates)

      const groupsResponse = await fetch('/api/groups', {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (groupsResponse.ok) {
        const groupsData = await groupsResponse.json()
        setGroups(groupsData.groups || [])
      }
      if (!silent) {
        const taggedResponse = await fetch('/api/receipts', {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (taggedResponse.ok) {
          const taggedData = await taggedResponse.json()
          const taggedReceipts = Array.isArray(taggedData) ? taggedData : taggedData.receipts
          setTaggedExpenses(
            (taggedReceipts || []).map(({ id, vendor_name, group_id, tags }: ReceiptRecord) => ({
              id,
              vendor_name,
              group_id,
              tags,
            })),
          )
        }
      }
      setIsLoadingGroups(false)
    } catch (error) {
      // Network/timeouts are not auth failures — keep the user on this screen.
      console.error('Failed to reload receipt:', error)
    } finally {
      if (!silent) setIsLoading(false)
    }
  }, [id, navigate, applyReceiptData])

  useEffect(() => {
    const unsubscribe = auth.onAuthStateChanged(async (user) => {
      if (!user) {
        navigate('/auth/login')
        return
      }
      await reloadReceipt({ silent: false })
    })

    return () => unsubscribe()
  }, [id, navigate, reloadReceipt])

  // Live-update when the AI assistant (or another client path) mutates this receipt.
  useEffect(() => {
    if (!id) return
    return subscribeToReceiptChanges((event) => {
      if (event.receiptId !== id) return
      if (event.action === 'deleted') {
        navigate('/')
        return
      }
      void reloadReceipt({ silent: true })
    })
  }, [id, navigate, reloadReceipt])

  // Auto-calculate driving distance when both addresses are set
  useEffect(() => {
    if (!isMileageEntry || !fromCoords || !toCoords) {
      if (!fromCoords || !toCoords) setCalculatedRoute(null)
      return
    }

    const calculateDistance = async () => {
      setIsCalculatingDistance(true)
      try {
        const result = await calculateDrivingDistance(fromCoords, toCoords)
        if (result) {
          setCalculatedRoute({
            distance: result.distanceMiles,
            duration: result.durationMinutes,
            encodedPolyline: result.encodedPolyline,
          })
          setMileage(result.distanceMiles.toString())
        } else {
          setCalculatedRoute(null)
        }
      } catch {
        setCalculatedRoute(null)
      } finally {
        setIsCalculatingDistance(false)
      }
    }

    calculateDistance()
  }, [fromCoords, toCoords, isMileageEntry])

  // Geocode addresses when they're loaded from saved mileage entry
  useEffect(() => {
    if (!isMileageEntry || !tripFrom || !tripTo || fromCoords || toCoords) return

    const geocodeAddresses = async () => {
      try {
        const [fromResult, toResult] = await Promise.all([
          geocodeAddress(tripFrom),
          geocodeAddress(tripTo),
        ])
        if (fromResult) setFromCoords(fromResult)
        if (toResult) setToCoords(toResult)
      } catch (error) {
        console.error("Failed to geocode addresses:", error)
      }
    }

    geocodeAddresses()
  }, [isMileageEntry, tripFrom, tripTo, fromCoords, toCoords])

  useEffect(() => {
    if (!receipt) return
    const currentReceiptDate = receiptDate ? receiptDate.toISOString().split('T')[0] : null
    const originalReceiptDate = receipt.receipt_date ? new Date(receipt.receipt_date).toISOString().split('T')[0] : null

    let changed: boolean
    if (isMileageEntry) {
      const originalParsed = parseMileageNotes(receipt.notes)
      changed =
        vendorName !== (receipt.vendor_name || "") ||
        totalAmount !== (receipt.total_amount?.toString() || "") ||
        currentReceiptDate !== originalReceiptDate ||
        groupId !== (receipt.group_id || null) ||
        JSON.stringify(tags) !== JSON.stringify(receipt.tags || []) ||
        description !== originalParsed.userNotes ||
        tripFrom !== originalParsed.tripFrom ||
        tripTo !== originalParsed.tripTo ||
        mileage !== originalParsed.mileage ||
        irsRateId !== (matchIrsRate(irsRates, originalParsed, receipt.receipt_date)?.id ?? "") ||
        isRoundTrip !== originalParsed.isRoundTrip
    } else {
      changed =
        vendorName !== (receipt.vendor_name || "") ||
        description !== (receipt.notes || "") ||
        totalAmount !== (receipt.total_amount?.toString() || "") ||
        currentReceiptDate !== originalReceiptDate ||
        groupId !== (receipt.group_id || null) ||
        JSON.stringify(tags) !== JSON.stringify(receipt.tags || []) ||
        JSON.stringify(lineItems) !== JSON.stringify(receipt.line_items || []) ||
        subtotal !== (receipt.subtotal ?? null) ||
        taxAmount !== (receipt.tax_amount ?? null) ||
        JSON.stringify(taxLines) !== JSON.stringify(normalizeTaxLines(receipt.tax_lines)) ||
        tipAmount !== (receipt.tip_amount ?? null)
    }
    setHasChanges(changed)
  }, [vendorName, description, totalAmount, receiptDate, groupId, tags, receipt, isMileageEntry, tripFrom, tripTo, mileage, irsRateId, irsRates, isRoundTrip, lineItems, subtotal, taxAmount, taxLines, tipAmount])

  // Auto-save effect with debounce
  useEffect(() => {
    if (!hasChanges || !receipt) return

    const autoSave = async () => {
      const user = auth.currentUser
      if (!user) return
      const token = await user.getIdToken()

      let notesValue: string | null = null
      let amountValue: number | null = totalAmount ? parseFloat(totalAmount) : null

      if (isMileageEntry) {
        const totalMiles = computedMileage
        if (totalMiles > 0) {
          amountValue = parseFloat((totalMiles * (selectedIrsRate?.value ?? 0)).toFixed(2))
        }
        const noteParts = [
          description.trim() || null,
          tripFrom && tripTo ? `${tripFrom.trim()} → ${tripTo.trim()}` : null,
          totalMiles > 0 && selectedIrsRate ? formatIrsRateNote(totalMiles, selectedIrsRate) : null,
          isRoundTrip ? `(round trip from ${parseFloat(mileage)} mi)` : null,
        ].filter(Boolean)
        notesValue = noteParts.length > 0 ? noteParts.join(" | ") : null
      } else {
        notesValue = description || null
      }

      setIsSaving(true)
      try {
        const response = await fetch('/api/receipts', {
          method: 'PATCH',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            id: receipt.id,
            vendor_name: vendorName,
            notes: notesValue,
            total_amount: amountValue,
            receipt_date: receiptDate ? receiptDate.toISOString() : null,
            group_id: groupId,
            tags,
            subtotal: isMileageEntry ? null : subtotal,
            tax_amount: isMileageEntry ? null : taxAmount,
            tax_lines: isMileageEntry ? null : taxLines,
            tip_amount: isMileageEntry ? null : tipAmount,
            line_items: isMileageEntry ? null : lineItems,
          }),
        })

        if (response.ok) {
          setReceipt(prev => prev ? {
            ...prev,
            vendor_name: vendorName,
            notes: notesValue,
            total_amount: amountValue,
            receipt_date: receiptDate ? receiptDate.toISOString() : null,
            group_id: groupId,
            tags,
            subtotal: isMileageEntry ? null : subtotal,
            tax_amount: isMileageEntry ? null : taxAmount,
            tax_lines: isMileageEntry ? null : taxLines,
            tip_amount: isMileageEntry ? null : tipAmount,
            line_items: isMileageEntry ? null : lineItems,
          } : null)
          // Amount/date/tag edits can change budget Signal totals and matches.
          revalidateMonitors()
        }
      } catch (error) {
        console.error('Auto-save failed:', error)
      } finally {
        setIsSaving(false)
      }
    }

    // Same pause as the vibe-coded viewer: the green check spins shortly after typing stops.
    const debounceTimer = setTimeout(autoSave, 800)
    return () => clearTimeout(debounceTimer)
  }, [vendorName, description, totalAmount, receiptDate, groupId, tags, hasChanges, receipt, isMileageEntry, tripFrom, tripTo, mileage, irsRateId, selectedIrsRate, isRoundTrip, computedMileage, lineItems, subtotal, taxAmount, taxLines, tipAmount])

  const handleDone = async () => {
    if (!hasChanges) {
      exit()
      return
    }

    const user = auth.currentUser
    if (!user || !receipt) {
      setSaveError('You must be signed in to save this entry.')
      return
    }

    setSaveError(null)
    setIsSaving(true)
    try {
      const token = await user.getIdToken()
      let notesValue: string | null = description || null
      let amountValue: number | null = totalAmount ? parseFloat(totalAmount) : null

      if (isMileageEntry) {
        const totalMiles = computedMileage
        if (totalMiles > 0) {
          amountValue = parseFloat((totalMiles * (selectedIrsRate?.value ?? 0)).toFixed(2))
        }
        const noteParts = [
          description.trim() || null,
          tripFrom && tripTo ? `${tripFrom.trim()} → ${tripTo.trim()}` : null,
          totalMiles > 0 && selectedIrsRate ? formatIrsRateNote(totalMiles, selectedIrsRate) : null,
          isRoundTrip ? `(round trip from ${parseFloat(mileage)} mi)` : null,
        ].filter(Boolean)
        notesValue = noteParts.length > 0 ? noteParts.join(' | ') : null
      }

      const response = await fetch('/api/receipts', {
        method: 'PATCH',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          id: receipt.id,
          vendor_name: vendorName,
          notes: notesValue,
          total_amount: amountValue,
          receipt_date: receiptDate ? receiptDate.toISOString() : null,
          group_id: groupId,
          tags,
          subtotal: isMileageEntry ? null : subtotal,
          tax_amount: isMileageEntry ? null : taxAmount,
          tax_lines: isMileageEntry ? null : taxLines,
          tip_amount: isMileageEntry ? null : tipAmount,
          line_items: isMileageEntry ? null : lineItems,
        }),
      })

      if (!response.ok) {
        const data = await response.json().catch(() => null)
        throw new Error(data?.error || 'Failed to save entry')
      }

      revalidateMonitors()
      exit()
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to save entry'
      console.error('Save before closing failed:', error)
      setSaveError(message)
    } finally {
      setIsSaving(false)
    }
  }

  const handleDelete = async () => {
    const current = receipt
    const user = auth.currentUser
    if (!current || !user) return

    setShowDeleteDialog(false)
    removeReceiptFromLists(current.id)
    exit()

    try {
      const token = await user.getIdToken()
      if (!token) throw new Error('You must be signed in')
      const response = await fetch('/api/receipts', {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ id: current.id }),
      })
      if (!response.ok) {
        const data = await response.json().catch(() => null)
        throw new Error(data?.error || 'Failed to delete expense')
      }
      revalidateMonitors()
      await commitDeletedReceipt(current.id)
    } catch (error) {
      restoreReceiptInLists(current)
      toast.error(error instanceof Error ? error.message : 'Failed to delete expense')
    }
  }

  const handleImageUpload = async (file: File) => {
      const user = auth.currentUser
      if (!user) return
      const token = await user.getIdToken()
    if (!token || !receipt) return

    setIsUploadingImage(true)
    try {
      const formData = new FormData()
      formData.append('file', file)

      const response = await fetch(`/api/receipts/${receipt.id}/image`, {
        method: 'PATCH',
        headers: {
          'Authorization': `Bearer ${token}`,
        },
        body: formData,
      })

      if (response.ok) {
        const data = await response.json()
        setReceipt(prev => prev ? { ...prev, image_pathname: data.receipt.image_pathname } : prev)
      } else {
        console.error('Failed to upload image')
      }
    } catch (err) {
      console.error('Error uploading image:', err)
    } finally {
      setIsUploadingImage(false)
    }
  }

  const handleImageDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setIsDraggingImage(false)
    const file = e.dataTransfer.files[0]
    if (file && file.type.startsWith('image/')) {
      handleImageUpload(file)
    }
  }

  const handleImageFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      handleImageUpload(file)
    }
  }

  if (isLoading) {
    return (
      <main className={`flex items-center justify-center bg-background ${embedded ? 'h-full' : 'min-h-screen'}`}>
        <Spinner className="size-8" />
      </main>
    )
  }

  if (!receipt) {
    return null
  }

  return (
    <main className={`flex flex-col overflow-hidden bg-background ${embedded ? 'h-full' : 'h-dvh'}`}>

      {/* Fullscreen trip map overlay (mobile) */}
      {isImageFullscreen && isMileageEntry && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-background"
          style={{
            paddingTop: 'env(safe-area-inset-top)',
            paddingBottom: 'var(--safe-bottom)',
          }}
        >
          <div className="relative flex min-h-0 flex-1 flex-col">
            <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-end gap-1 px-4 py-3">
              <NativeSlot id="receipt.viewer.map.close" group="receipt.viewer.header.trailing" label="Close" symbol="xmark" onPress={() => setIsImageFullscreen(false)}>
                <Button
                  variant="ghost"
                  size="icon"
                  className="pointer-events-auto rounded-full bg-background/70 backdrop-blur-sm"
                  onClick={() => setIsImageFullscreen(false)}
                  aria-label="Close fullscreen"
                >
                  <X className="size-4" />
                </Button>
              </NativeSlot>
            </div>
            <div className="relative isolate mx-4 mb-8 mt-14 min-h-0 flex-1 overflow-hidden rounded-lg border border-border">
              <MileageMap
                fromAddress={tripFrom}
                toAddress={tripTo}
                fromCoords={fromCoords}
                toCoords={toCoords}
                mileage={computedMileage}
                encodedPolyline={calculatedRoute?.encodedPolyline}
              />
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen image overlay (mobile) */}
      {isImageFullscreen && (isHtmlEmailReceipt(receipt) || (!isTextOnlySmsReceipt(receipt) && receipt.image_pathname && !receipt.image_pathname.startsWith("manual/"))) && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-background"
          style={{
            paddingTop: 'env(safe-area-inset-top)',
            paddingBottom: 'var(--safe-bottom)',
          }}
        >
          <div className="relative flex min-h-0 flex-1 flex-col">
          {/* Header with download (left) and close (right) buttons */}
          <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-1 px-4 py-3">
            {hasDownloadableFile && (
              <NativeSlot id="receipt.viewer.download" group="receipt.viewer.header.leading" label="Download" symbol="arrow.down.circle" disabled={isDownloading} onPress={handleDownload}>
                <Button
                  variant="ghost"
                  size="icon"
                  className="pointer-events-auto rounded-full bg-background/70 backdrop-blur-sm"
                  onClick={handleDownload}
                  disabled={isDownloading}
                  title="Download"
                  aria-label="Download expense"
                >
                  {isDownloading ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
                </Button>
              </NativeSlot>
            )}
            <NativeSlot id="receipt.viewer.close" group="receipt.viewer.header.trailing" label="Close" symbol="xmark" onPress={() => setIsImageFullscreen(false)}>
              <Button
                variant="ghost"
                size="icon"
                className="pointer-events-auto ml-auto rounded-full bg-background/70 backdrop-blur-sm"
                onClick={() => setIsImageFullscreen(false)}
                aria-label="Close fullscreen"
              >
                <X className="size-4" />
              </Button>
            </NativeSlot>
          </div>

          {isHtmlEmailReceipt(receipt) ? (
            <EmailPreviewFrame html={getReceiptEmailPreviewHtml(receipt)} className="mt-14 flex-1 w-full bg-white" />
          ) : isPdfFile(receipt.image_pathname) ? (
            /* PDF file - use PdfViewer */
            <PdfViewer
              pdfUrl={getImageUrl(receipt.image_pathname)}
              downloadFileName={receipt.source === 'email-entry' ? 'email-receipt.pdf' : 'receipt.pdf'}
              className="mt-14 flex-1"
              fullHeight
              showControls
              slotGroup="viewer.controls"
            />
          ) : (
            <>
              {/* Zoomable image container */}
              <div 
                ref={zoomContainerRef}
                className="flex h-full items-center justify-center overflow-hidden px-4 pb-8 pt-14 touch-none"
                onTouchStart={handleTouchStart}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
                onMouseDown={handleMouseDown}
                onMouseMove={handleMouseMove}
                onMouseUp={handleMouseUp}
                onMouseLeave={handleMouseUp}
                onWheel={handleWheel}
                style={{ cursor: zoomScale > 1 ? 'grab' : 'default' }}
              >
                <img
                  src={getImageUrl(currentPagePathname)}
                  alt={`Expense fullscreen, page ${pageIndex + 1} of ${Math.max(pagePathnames.length, 1)}`}
                  className="max-h-full max-w-full border border-border rounded-lg object-contain select-none"
                  style={{
                    transform: `scale(${zoomScale}) translate(${zoomPosition.x / zoomScale}px, ${zoomPosition.y / zoomScale}px)`,
                    transition: initialPinchDistance.current === null && !isPanning.current ? 'transform 0.2s ease-out' : 'none',
                  }}
                  draggable={false}
                />
              </div>

              {/* Bottom zoom controls */}
              <NativeSlotGroup id="viewer.controls" group="viewer.controls" className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-1.5 rounded-full bg-black/70 backdrop-blur-sm px-1.5 py-1.5">
                <PagePager page={pageIndex} count={pagePathnames.length} onChange={handlePageChange} slotGroup="viewer.controls" />
                <NativeSlot id="viewer.controls.zoomOut" group="viewer.controls" order={2} label="Zoom out" symbol="minus.magnifyingglass" disabled={zoomScale <= 1} outline={false} onPress={handleZoomOut}>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7 text-white hover:bg-white/20 hover:text-white"
                    onClick={handleZoomOut}
                    disabled={zoomScale <= 1}
                    aria-label="Zoom out"
                  >
                    <ZoomOut className="size-3.5" />
                  </Button>
                </NativeSlot>
                <span className="min-w-[2.5rem] text-center text-xs font-medium text-white">
                  {Math.round(zoomScale * 100)}%
                </span>
                <NativeSlot id="viewer.controls.zoomIn" group="viewer.controls" order={3} label="Zoom in" symbol="plus.magnifyingglass" disabled={zoomScale >= 5} outline={false} onPress={handleZoomIn}>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7 text-white hover:bg-white/20 hover:text-white"
                    onClick={handleZoomIn}
                    disabled={zoomScale >= 5}
                    aria-label="Zoom in"
                  >
                    <ZoomIn className="size-3.5" />
                  </Button>
                </NativeSlot>
                {zoomScale > 1 && (
                  <NativeSlot id="viewer.controls.zoomReset" group="viewer.controls" order={4} label="Reset zoom" symbol="arrow.counterclockwise" outline={false} onPress={handleResetZoom}>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7 text-white hover:bg-white/20 hover:text-white"
                      onClick={handleResetZoom}
                      aria-label="Reset zoom"
                    >
                      <RotateCcw className="size-3.5" />
                    </Button>
                  </NativeSlot>
                )}
              </NativeSlotGroup>
            </>
          )}
          </div>
        </div>
      )}

      <header className={`z-10 shrink-0 border-b bg-background pt-[env(safe-area-inset-top)] transition-colors duration-150 ${scrollEdges.top ? 'border-border' : 'border-transparent'}`}>
          <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
            {embedded ? (
              <span className="px-2 text-sm font-medium text-foreground">Expense</span>
            ) : (
              <NativeSlot
                enabled={!isImageFullscreen}
                id="receipt.back"
                group="receipt.header.leading"
                label="Back"
                symbol="chevron.left"
                onPress={() => (fromDuplicate ? navigate(`/?duplicate=${duplicateId}`) : exit())}
              >
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => (fromDuplicate ? navigate(`/?duplicate=${duplicateId}`) : exit())}
                  aria-label="Back"
                >
                  <ArrowLeft className="size-4" />
                </Button>
              </NativeSlot>
            )}
            <NativeSlot
              enabled={!embedded && !isImageFullscreen}
              id="receipt.close"
              group="receipt.header.trailing"
              label="Close"
              symbol="xmark"
              onPress={() => (fromDuplicate ? navigate(`/?duplicate=${duplicateId}`) : exit())}
            >
              <Button
                variant="ghost"
                size="icon"
                onClick={() => (fromDuplicate ? navigate(`/?duplicate=${duplicateId}`) : exit())}
                title="Close"
                aria-label="Close"
              >
                <X className="size-4" />
              </Button>
            </NativeSlot>
          </div>
        </header>

      <div ref={scrollEdges.ref} onScroll={scrollEdges.onScroll} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto max-w-6xl px-4 py-4">
        <div className={embedded ? 'grid gap-6' : 'grid gap-4 lg:grid-cols-2 lg:gap-x-6'}>
          {/* Image / Mileage Map */}
          <div
            className={
              embedded
                ? 'relative overflow-hidden rounded-xl border bg-muted/30'
                : 'hidden overflow-hidden rounded-xl border bg-muted/30 lg:block lg:sticky lg:top-4 lg:self-start'
            }
          >
            {hasDownloadableFile && (isHtmlEmailReceipt(receipt) || isPdfFile(currentPagePathname)) && (
              <div className="absolute right-3 top-3 z-10 rounded-full bg-black/70 backdrop-blur-sm">
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8 rounded-full text-white hover:bg-white/20 hover:text-white"
                  onClick={handleDownload}
                  disabled={isDownloading}
                  title="Download"
                  aria-label="Download expense"
                >
                  {isDownloading ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
                </Button>
              </div>
            )}
            {isHtmlEmailReceipt(receipt) ? (
              <div className="w-full" style={{ height: previewHeight }}>
                <EmailPreviewFrame html={getReceiptEmailPreviewHtml(receipt)} className="size-full bg-white rounded-xl" />
              </div>
            ) : isTextOnlySmsReceipt(receipt) || receipt.image_pathname?.startsWith("manual/") ? (
              isMileageEntry ? (
                <div className="w-full" style={{ height: previewHeight }}>
                  <MileageMap
                    fromAddress={tripFrom}
                    toAddress={tripTo}
                    fromCoords={fromCoords}
                    toCoords={toCoords}
                    mileage={computedMileage}
                    encodedPolyline={calculatedRoute?.encodedPolyline}
                  />
                </div>
              ) : (
                <div
                  onDrop={handleImageDrop}
                  onDragOver={(e) => { e.preventDefault(); setIsDraggingImage(true) }}
                  onDragLeave={(e) => { e.preventDefault(); setIsDraggingImage(false) }}
                  style={{ height: previewHeight }}
                  className={`relative flex w-full flex-col items-center justify-center gap-4 text-center rounded-xl transition-all duration-200 ${isUploadingImage ? "pointer-events-none opacity-50" : ""} ${isDraggingImage ? "border-2 border-dashed border-primary/50 bg-primary/5 scale-[1.01]" : receipt.image_pathname && !receipt.image_pathname.startsWith("manual/") ? "border-2 border-dashed border-border/50 bg-muted/25 hover:border-border hover:bg-muted/35" : "bg-transparent hover:bg-muted/10"}`}
                >
                  {isUploadingImage ? (
                    <div className="flex flex-col items-center gap-4">
                      <div className="flex size-14 items-center justify-center rounded-full bg-muted">
                        <Loader2 className="size-6 animate-spin text-primary" />
                      </div>
                      <p className="text-base font-medium text-foreground/80">Uploading...</p>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-4">
                      <div className={`flex size-14 items-center justify-center rounded-full transition-colors ${isDraggingImage ? "bg-primary/15" : "bg-muted"}`}>
                        <Upload className={`size-6 transition-colors ${isDraggingImage ? "text-primary" : "text-muted-foreground"}`} />
                      </div>
                      <div className="space-y-1">
                        <p className="text-base font-medium text-foreground/80">Drop an Expense</p>
                      </div>
                    </div>
                  )}

                  {/* Browse button - bottom right */}
                  <label className="cursor-pointer absolute bottom-4 right-4">
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleImageFileSelect}
                      disabled={isUploadingImage}
                      className="hidden"
                    />
                    <div className="flex size-9 items-center justify-center rounded-full border border-border bg-background text-muted-foreground shadow-sm transition-colors hover:bg-muted hover:text-foreground">
                      <Plus className="size-4" />
                    </div>
                  </label>
                </div>
              )
            ) : currentPagePathname && isPdfFile(currentPagePathname) ? (
              /* PDF file - use PdfViewer */
              <div className="w-full" style={{ height: previewHeight }}>
                <PdfViewer
                  pdfUrl={getImageUrl(currentPagePathname)}
                  downloadFileName={receipt.source === 'email-entry' ? 'email-receipt.pdf' : 'receipt.pdf'}
                  className="rounded-xl"
                  fullHeight
                  showControls
                />
              </div>
            ) : receipt.image_pathname ? (
              <div className="relative flex flex-col" style={{ height: previewHeight }}>
                {/* Zoomable image container */}
                <div 
                  className="flex flex-1 items-center justify-center overflow-hidden touch-none"
                  onMouseDown={handleDesktopMouseDown}
                  onMouseMove={handleDesktopMouseMove}
                  onMouseUp={handleDesktopMouseUp}
                  onMouseLeave={handleDesktopMouseUp}
                  onWheel={handleDesktopWheel}
                  style={{ cursor: desktopZoomScale > 1 ? 'grab' : 'default' }}
                >
                  <img
                    src={getImageUrl(currentPagePathname)}
                    alt={`Expense, page ${pageIndex + 1} of ${Math.max(pagePathnames.length, 1)}`}
                    className="max-h-full max-w-full object-contain select-none"
                    style={{
                      transform: `scale(${desktopZoomScale}) translate(${desktopZoomPosition.x / desktopZoomScale}px, ${desktopZoomPosition.y / desktopZoomScale}px)`,
                      transition: isDesktopDragging.current ? 'none' : 'transform 0.2s ease-out',
                    }}
                    draggable={false}
                  />
                </div>
                
                {/* Bottom zoom controls - floating pill */}
                <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-1.5 rounded-full bg-black/70 backdrop-blur-sm px-1.5 py-1.5">
                  <PagePager page={pageIndex} count={pagePathnames.length} onChange={handlePageChange} />
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7 text-white hover:bg-white/20 hover:text-white"
                    onClick={handleDesktopZoomOut}
                    disabled={desktopZoomScale <= 1}
                    aria-label="Zoom out"
                  >
                    <ZoomOut className="size-3.5" />
                  </Button>
                  <span className="min-w-[2.5rem] text-center text-xs font-medium text-white">
                    {Math.round(desktopZoomScale * 100)}%
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-7 text-white hover:bg-white/20 hover:text-white"
                    onClick={handleDesktopZoomIn}
                    disabled={desktopZoomScale >= 5}
                    aria-label="Zoom in"
                  >
                    <ZoomIn className="size-3.5" />
                  </Button>
                  {desktopZoomScale > 1 && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7 text-white hover:bg-white/20 hover:text-white"
                      onClick={handleDesktopResetZoom}
                      aria-label="Reset zoom"
                    >
                      <RotateCcw className="size-3.5" />
                    </Button>
                  )}
                  {hasDownloadableFile && (
                    <>
                      <span className="mx-0.5 h-4 w-px bg-white/25" aria-hidden="true" />
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-7 text-white hover:bg-white/20 hover:text-white"
                        onClick={handleDownload}
                        disabled={isDownloading}
                        title="Download"
                        aria-label="Download expense"
                      >
                        {isDownloading ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
                      </Button>
                    </>
                  )}
                </div>
              </div>
            ) : <div className="w-full" style={{ height: previewHeight }} />}
          </div>

          {/* Details scroll with the page; the preview stays pinned beside them on desktop. */}
          <div className="m-0 min-w-0 space-y-6">

            {/* Mobile receipt thumbnail / upload - hidden when already shown in the side panel */}
            {!isMileageEntry && (
              <div className={embedded ? 'hidden' : 'lg:hidden'}>
                {isTextOnlySmsReceipt(receipt) ? (
                  <div className={`${RECEIPT_CARD_CLASSES} w-full`}>
                    <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted">
                      <MessageSquare className="size-5 text-muted-foreground" />
                    </div>
                    <p className="truncate font-medium">SMS Entry</p>
                  </div>
                ) : isHtmlEmailReceipt(receipt) || (receipt.image_pathname && !receipt.image_pathname.startsWith("manual/") && !isTextOnlySmsReceipt(receipt)) ? (
                  /* Has image - show thumbnail + expand */
                  <button
                    onClick={() => setIsImageFullscreen(true)}
                    aria-label="View expense fullscreen"
                    className={`${RECEIPT_CARD_CLASSES} w-full text-left transition-colors hover:bg-muted/30`}
                  >
                    <ReceiptThumbnail
                      kind={isHtmlEmailReceipt(receipt) ? "email" : receiptThumbnailKind(receipt.image_pathname, null)}
                      imageUrl={getImageUrl(receipt.image_pathname)}
                    />
                    <div className="min-w-0 flex-1 text-left">
                      <p className="truncate font-medium">{isHtmlEmailReceipt(receipt) ? 'Forwarded Email' : isPdfFile(receipt.image_pathname) ? 'PDF Document' : 'Expense Image'}</p>
                    </div>
                    <Maximize2 className="size-5 shrink-0 text-muted-foreground pr-1" />
                  </button>
                ) : (
                  /* No image - show upload prompt */
                  <>
                    <input
                      ref={mobileFileInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handleImageFileSelect}
                      disabled={isUploadingImage}
                    />
                    <button
                      onClick={() => mobileFileInputRef.current?.click()}
                      disabled={isUploadingImage}
                      className="flex w-full items-center gap-3 rounded-xl border border-dashed border-border bg-card p-2 transition-colors hover:bg-muted/30"
                    >
                      <div className="inline-flex size-16 shrink-0 items-center justify-center rounded-lg border border-dashed border-border bg-muted/20 text-muted-foreground">
                        {isUploadingImage ? (
                          <Loader2 className="size-5 animate-spin" />
                        ) : (
                          <Upload className="size-5" />
                        )}
                      </div>
                      <p className="text-sm font-medium text-muted-foreground">
                        {isUploadingImage ? "Uploading..." : "Add Expense"}
                      </p>
                    </button>
                  </>
                )}
              </div>
            )}

            {/* Mobile trip map tile */}
            {isMileageEntry && (
              <div className={embedded ? "hidden" : "lg:hidden"}>
                <button
                  type="button"
                  onClick={() => setIsImageFullscreen(true)}
                  aria-label="View trip map fullscreen"
                  className={`${RECEIPT_CARD_CLASSES} w-full text-left transition-colors hover:bg-muted/30`}
                >
                  <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted">
                    <MapPin className="size-5 text-muted-foreground" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1 text-left">
                    <p className="truncate font-medium">Trip Map</p>
                  </div>
                  <Maximize2 className="size-5 shrink-0 text-muted-foreground pr-1" />
                </button>
              </div>
            )}

            {/* Trip Name / Vendor */}
            <div>
              <label className="mb-2 block text-sm font-medium text-muted-foreground">
                {isMileageEntry ? "Trip Name" : "Vendor"}
              </label>
              <Input
                value={vendorName}
                onChange={(e) => setVendorName(e.target.value)}
                placeholder={isMileageEntry ? "e.g. Client site visit" : "Enter vendor name"}
              />
            </div>

            {/* Mileage-specific fields */}
            {isMileageEntry && (
              <>
                {/* From / To */}
                <div className="space-y-4">
                  <div>
                    <label className="mb-2 block text-sm font-medium text-muted-foreground">From</label>
                    <AddressAutocomplete
                      value={tripFrom}
                      onChange={setTripFrom}
                      onCoordinatesChange={setFromCoords}
                      placeholder="Start address"
                    />
                  </div>
                  <div>
                    <label className="mb-2 block text-sm font-medium text-muted-foreground">To</label>
                    <AddressAutocomplete
                      value={tripTo}
                      onChange={setTripTo}
                      onCoordinatesChange={setToCoords}
                      placeholder="Destination address"
                    />
                  </div>

                  {isCalculatingDistance && (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Spinner className="size-4" />
                      Calculating driving distance...
                    </div>
                  )}

                  {calculatedRoute && !isCalculatingDistance && (
                    <div className="flex items-center gap-2 rounded-md bg-muted/50 px-3 py-2 text-sm">
                      <Navigation className="size-4 text-primary" />
                      <span>
                        <strong>{calculatedRoute.distance} miles</strong> driving distance
                        <span className="text-muted-foreground"> (~{calculatedRoute.duration} min)</span>
                      </span>
                    </div>
                  )}
                </div>

                {/* Total Mileage */}
                <div>
                  <label className="mb-2 block text-sm font-medium text-muted-foreground">
                    Total Mileage <span className="text-destructive">*</span>
                  </label>
                  <Input
                    type="number"
                    min="0"
                    step="0.1"
                    placeholder="0.0"
                    value={mileage}
                    onChange={(e) => setMileage(e.target.value)}
                  />
                </div>

                {/* Round Trip */}
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="round-trip"
                    checked={isRoundTrip}
                    onCheckedChange={(checked) => setIsRoundTrip(checked === true)}
                  />
                  <label htmlFor="round-trip" className="cursor-pointer text-sm text-muted-foreground">
                    Round trip (double the mileage)
                  </label>
                </div>

                {/* IRS Tax Year Rate */}
                <div>
                  <label className="mb-2 block text-sm font-medium text-muted-foreground">IRS Tax Year Rate</label>
                  <Select value={irsRateId || undefined} onValueChange={setIrsRateId} disabled={!irsRates.length}>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder={irsRates.length ? "Select IRS rate" : "Loading IRS rates..."} />
                    </SelectTrigger>
                    <SelectContent>
                      {irsRates.map((rate) => (
                        <SelectItem key={rate.id} value={rate.id}>{rate.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Reimbursement preview */}
                {computedMileage > 0 && (
                  <div className="rounded-lg border bg-muted/40 px-4 py-3">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">
                        {computedMileage} miles &times; {formatIrsRatePreview(selectedIrsRate) || "$0/mi"}
                      </span>
                      <span className="font-semibold text-foreground">${computedReimbursement}</span>
                    </div>
                  </div>
                )}
              </>
            )}

              {/* Line Items + Tax/Tip (for regular receipts) */}
              {!isMileageEntry && (
                <ReceiptBreakdown
                  items={lineItems}
                  subtotal={subtotal}
                  taxAmount={taxAmount}
                  taxLines={taxLines}
                  tipAmount={tipAmount}
                  onItemsChange={setLineItems}
                  onSubtotalChange={setSubtotal}
                  onTaxChange={setTaxAmount}
                  onTaxLinesChange={setTaxLines}
                  onTipChange={setTipAmount}
                  onTotalChange={setTotalAmount}
                />
              )}

            {/* Total Amount */}
            {!isMileageEntry ? (
              <div>
                <label className="mb-2 block text-sm font-medium text-muted-foreground">
                  Total Amount
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">$</span>
                  <Input
                    type="number"
                    step="0.01"
                    value={totalAmount}
                    onChange={(e) => setTotalAmount(e.target.value)}
                    placeholder="0.00"
                    className="pl-7 text-lg font-semibold"
                  />
                </div>
              </div>
            ) : (
              <div>
                <label className="mb-2 block text-sm font-medium text-muted-foreground">
                  Total Amount
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">$</span>
                  <Input
                    type="text"
                    value={computedReimbursement ?? ''}
                    readOnly
                    className="pl-7 text-lg font-semibold bg-muted/30"
                  />
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Calculated from mileage × IRS rate</p>
              </div>
            )}

            {/* Receipt Date */}
            <div>
              <label className="mb-2 block text-sm font-medium text-muted-foreground">
                {isMileageEntry ? "Date" : "Expense Date"}
              </label>
              <div className="relative">
                <Input
                  type="text"
                  value={receiptDate ? format(receiptDate, "MM/dd/yyyy") : ""}
                  placeholder="MM/DD/YYYY"
                  onChange={(event) => {
                    const parsed = new Date(event.target.value)
                    if (!isNaN(parsed.getTime())) updateReceiptDate(parsed)
                  }}
                  className="w-full pr-10"
                />
                <button
                  type="button"
                  aria-label="Choose date"
                  onClick={() => setIsDatePickerOpen(true)}
                  className="absolute right-1 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground"
                >
                  <CalendarIcon className="size-4" />
                </button>
              </div>
              <DatePickerDialog
                open={isDatePickerOpen}
                onOpenChange={setIsDatePickerOpen}
                title={isMileageEntry ? "Date" : "Expense Date"}
                value={receiptDate}
                onApply={updateReceiptDate}
                onClear={() => updateReceiptDate(undefined)}
              />
            </div>

            {/* Group */}
            <div>
              <label className="mb-2 block text-sm font-medium text-muted-foreground">
                Group
              </label>
              {isLoadingGroups ? (
                <div className="flex h-10 items-center md:h-[30px]">
                  <Spinner className="size-4" />
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  {groups.map((group) => {
                    const isSelected = group.id === groupId
                    return (
                      <button
                        key={group.id}
                        type="button"
                        onClick={() => setGroupId(isSelected ? null : group.id)}
                        aria-pressed={isSelected}
                        className={cn(
                          "inline-flex min-h-10 items-center gap-2 rounded-full border px-4 py-2 text-base font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0 md:px-3 md:py-1 md:text-sm",
                          isSelected
                            ? "border-foreground bg-muted text-foreground"
                            : "bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground",
                        )}
                      >
                        <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: group.color }} />
                        <span className="max-w-[12rem] truncate">{group.name}</span>
                        {isSelected && <Check className="size-3.5 shrink-0" strokeWidth={2.5} />}
                      </button>
                    )
                  })}
                  <button
                    type="button"
                    onClick={() => setGroupOpen(true)}
                    aria-label="Add group"
                    className="inline-flex size-10 shrink-0 items-center justify-center rounded-full border border-dashed bg-muted/40 text-muted-foreground transition-colors hover:border-solid hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:size-[30px]"
                  >
                    <Plus className="size-4 md:size-3.5" strokeWidth={2.5} />
                  </button>
                </div>
              )}
              <ExpenseGroupDialog
                open={groupOpen}
                onOpenChange={setGroupOpen}
                onCreated={(group) => {
                  setGroups((current) => [...current, group].sort((a, b) => a.name.localeCompare(b.name)))
                  setGroupId(group.id)
                }}
              />
            </div>

            {/* Tags */}
            <div>
              <label className="mb-2 block text-sm font-medium text-muted-foreground">
                Tags
              </label>

              <div className="flex flex-wrap items-center gap-2">
                {tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-full border bg-muted/40 py-2 pl-4 pr-2.5 text-base font-medium text-foreground md:min-h-0 md:py-1 md:pl-3 md:pr-2 md:text-sm"
                  >
                    <span className="max-w-[12rem] truncate">{tag}</span>
                    <button
                      type="button"
                      onClick={() => setTags((current) => current.filter((existing) => existing !== tag))}
                      className="rounded-full p-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:p-0.5"
                      aria-label={`Remove tag ${tag}`}
                    >
                      <X className="size-4 md:size-3.5" />
                    </button>
                  </span>
                ))}
                <button
                  type="button"
                  onClick={() => setTagsOpen(true)}
                  aria-label={tags.length > 0 ? "Edit tags" : "Add tags"}
                  className="inline-flex size-10 shrink-0 items-center justify-center rounded-full border border-dashed bg-muted/40 text-muted-foreground transition-colors hover:border-solid hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:size-[30px]"
                >
                  <Plus className="size-4 md:size-3.5" strokeWidth={2.5} />
                </button>
              </div>
              <ExpenseTagsDialog
                expense={tagsOpen ? { id: receipt.id, vendor_name: vendorName || receipt.vendor_name, tags } : null}
                knownTags={knownTags}
                onOpenChange={setTagsOpen}
                onApply={setTags}
              />
            </div>

            {/* Notes */}
            <div>
              <label className="mb-2 block text-sm font-medium text-muted-foreground">
                Notes
              </label>
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={
                  isMileageEntry
                    ? "e.g. Meeting with John at downtown office"
                    : "e.g. Office supplies, lunch with client, etc."
                }
              />
            </div>

            {/* Store / return details (regular expenses only) */}
            {!isMileageEntry && (
              <ReturnInstructions key={`return-${receipt.id}`} receiptId={receipt.id} />
            )}

            {/* Metadata */}
            <div className="rounded-lg border p-4">
              <dl className="space-y-2 text-sm">
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Uploaded</dt>
                  <dd>{format(new Date(receipt.created_at), "PPP 'at' h:mm a")}</dd>
                </div>
              </dl>
            </div>

          </div>
        </div>
      </div>

      </div>{/* end flex-1 scroll */}

      {/* Footer - real flex child, so it's confined to this column even when the assistant rail is open */}
      <div ref={embedded ? undefined : footerRef} className={`shrink-0 border-t bg-background transition-colors duration-150 ${scrollEdges.bottom ? 'border-border' : 'border-transparent'}`}>
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 pb-[calc(0.75rem+var(--safe-bottom))] pt-3 md:pb-3">
          <NativeSlot
            enabled={!embedded && !isImageFullscreen}
            id="receipt.delete"
            group="receipt.footer.leading"
            label="Delete expense"
            symbol="trash"
            onPress={() => setShowDeleteDialog(true)}
          >
            <Button
              variant="trash"
              size="icon"
              onClick={() => setShowDeleteDialog(true)}
              title="Delete expense"
            >
              <Trash2 className="size-4" />
            </Button>
          </NativeSlot>
          <div className="flex items-center gap-3">
            {saveError ? (
              <span className="max-w-48 text-right text-xs text-destructive">{saveError}</span>
            ) : null}
            <NativeSlot
              enabled={!embedded && !isImageFullscreen}
              id="receipt.askAI"
              group="receipt.footer.trailing"
              order={0}
              label="Ask AI"
              symbol="sparkles"
              onPress={openAssistant}
            >
              <Button
                variant="ghost"
                className="gap-1.5 bg-muted/50"
                onClick={openAssistant}
                title="Ask the assistant"
              >
                <Sparkles className="size-4" />
                Ask AI
              </Button>
            </NativeSlot>
            <NativeSlot
              enabled={!embedded && !isImageFullscreen}
              id="receipt.done"
              group="receipt.footer.trailing"
              order={1}
              label="Done"
              symbol="checkmark"
              prominent
              disabled={isSaving}
              onPress={handleDone}
            >
              <Button
                size="icon"
                onClick={handleDone}
                aria-label="Done"
                title={isSaving ? "Saving..." : "Done"}
                className="bg-success-solid text-success-foreground hover:bg-success-solid-hover"
              >
                {isSaving ? <Spinner className="size-4" /> : <Check className="size-4" />}
              </Button>
            </NativeSlot>
          </div>
        </div>
      </div>

      {/* Delete Confirmation */}
      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
<AlertDialogTitle>Delete Expense?</AlertDialogTitle>
              <AlertDialogDescription>
                This will move the expense from {receipt.vendor_name || "Unknown"} to Recently Deleted. It will be permanently deleted after 15 days.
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
    </main>
  )
}

export default function ReceiptDetailPage() {
  return <ReceiptDetail />
}
