
import { useState, useEffect, useMemo } from "react"
import { useScrollEdges } from "@/hooks/use-scroll-edges"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Checkbox } from "@/components/ui/checkbox"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { DatePickerDialog } from "@/components/ui/date-picker-dialog"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Loader2, PenLine, Car, X, Plus, CalendarIcon, Check, Navigation } from "lucide-react"
import { format } from "date-fns"
import {
  fetchIrsRates,
  findIrsRate,
  formatIrsRateNote,
  formatIrsRatePreview,
  getDefaultIrsRate,
  getIrsRateForDate,
  type IrsMileageRate,
} from "@/lib/irs-rates"
import { AddressAutocomplete, calculateDrivingDistance } from "@/components/address-autocomplete"
import { StaticMileageMap } from "@/components/static-mileage-map"
import { ExpenseTagsDialog } from "@/components/monitors/expense-tags-dialog"
import { ExpenseGroupDialog } from "@/components/monitors/expense-group-dialog"
import { rankTagSuggestions, type TaggedExpense } from "@/lib/monitors/tag-suggestions"
import { cn } from "@/lib/utils"

interface ReceiptGroup {
  id: string
  name: string
  color: string
}

interface ManualEntryFormProps {
  onSuccess: (receipt: Record<string, unknown>) => void
  token: string
  groups: ReceiptGroup[]
}

export function ManualEntryForm({ onSuccess, token, groups: initialGroups }: ManualEntryFormProps) {
  const scrollEdges = useScrollEdges()
  const [activeTab, setActiveTab] = useState<"regular" | "mileage">("regular")

  // Shared groups state (so creating a group in one tab persists to the other)
  const [groups, setGroups] = useState<ReceiptGroup[]>(initialGroups)
  const [groupOpen, setGroupOpen] = useState(false)
  const [taggedExpenses, setTaggedExpenses] = useState<TaggedExpense[]>([])

  // Regular entry state
  const [vendor, setVendor] = useState("")
  const [description, setDescription] = useState("")
  const [amount, setAmount] = useState("")
  const [date, setDate] = useState<Date | undefined>(undefined)
  const [isExpenseDateOpen, setIsExpenseDateOpen] = useState(false)
  const [regularGroupId, setRegularGroupId] = useState("")
  const [regularTags, setRegularTags] = useState<string[]>([])
  const [regularTagsOpen, setRegularTagsOpen] = useState(false)
  const [isSubmittingRegular, setIsSubmittingRegular] = useState(false)
  const [regularError, setRegularError] = useState<string | null>(null)

  // Mileage entry state
  const [tripName, setTripName] = useState("")
  // Tracks the last value we auto-generated for tripName, so we only keep
  // overwriting it while the user hasn't typed a custom name of their own.
  const [tripNameAutoValue, setTripNameAutoValue] = useState<string | null>(null)
  const [mileageDescription, setMileageDescription] = useState("")
  const [tripFrom, setTripFrom] = useState("")
  const [tripTo, setTripTo] = useState("")
  const [fromCoords, setFromCoords] = useState<{ lat: number; lon: number } | null>(null)
  const [toCoords, setToCoords] = useState<{ lat: number; lon: number } | null>(null)
  const [mileage, setMileage] = useState("")
  const [isCalculatingDistance, setIsCalculatingDistance] = useState(false)
  const [calculatedRoute, setCalculatedRoute] = useState<{ distance: number; duration: number; encodedPolyline?: string | null } | null>(null)
  const [irsRates, setIrsRates] = useState<IrsMileageRate[]>([])
  const [irsRateId, setIrsRateId] = useState("")
  const [isRoundTrip, setIsRoundTrip] = useState(false)
  const [mileageDate, setMileageDate] = useState<Date | undefined>(undefined)
  const [isMileageDateOpen, setIsMileageDateOpen] = useState(false)
  const [mileageGroupId, setMileageGroupId] = useState("")
  const [mileageTags, setMileageTags] = useState<string[]>(["Mileage Entry"])
  const [mileageTagsOpen, setMileageTagsOpen] = useState(false)
  const [isSubmittingMileage, setIsSubmittingMileage] = useState(false)
  const [mileageError, setMileageError] = useState<string | null>(null)

  const regularKnownTags = useMemo(
    () => rankTagSuggestions(taggedExpenses, { vendorName: vendor, groupId: regularGroupId || null }),
    [taggedExpenses, vendor, regularGroupId],
  )
  const mileageKnownTags = useMemo(
    () => rankTagSuggestions(taggedExpenses, { vendorName: tripName, groupId: mileageGroupId || null }),
    [taggedExpenses, tripName, mileageGroupId],
  )

  useEffect(() => {
    let cancelled = false
    const loadTaggedExpenses = async () => {
      try {
        const response = await fetch("/api/receipts", { headers: { Authorization: `Bearer ${token}` } })
        if (!response.ok || cancelled) return
        const data = await response.json()
        const receipts = Array.isArray(data) ? data : data.receipts
        if (!cancelled) {
          setTaggedExpenses(
            (receipts || []).map(({ id, vendor_name, group_id, tags }: TaggedExpense) => ({
              id,
              vendor_name,
              group_id,
              tags,
            })),
          )
        }
      } catch {
        // Suggestions are optional; manual entry still works without them.
      }
    }
    void loadTaggedExpenses()
    return () => {
      cancelled = true
    }
  }, [token])

  useEffect(() => {
    let cancelled = false

    const loadRates = async () => {
      try {
        const rates = await fetchIrsRates(token)
        if (cancelled) return
        setIrsRates(rates)
        setIrsRateId((currentId) => {
          if (currentId && rates.some((rate) => rate.id === currentId)) return currentId
          return getDefaultIrsRate(rates)?.id ?? ""
        })
      } catch {
        if (!cancelled) setIrsRates([])
      }
    }

    loadRates()
    return () => {
      cancelled = true
    }
  }, [token])

  // Calculate driving distance when both addresses are selected
  useEffect(() => {
    const calculateDistance = async () => {
      if (!fromCoords || !toCoords) {
        setCalculatedRoute(null)
        return
      }

      setIsCalculatingDistance(true)
      try {
        const result = await calculateDrivingDistance(fromCoords, toCoords)
        if (result) {
          setCalculatedRoute({
            distance: result.distanceMiles,
            duration: result.durationMinutes,
            encodedPolyline: result.encodedPolyline,
          })
          // Auto-fill the mileage field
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
  }, [fromCoords, toCoords])

  // Auto-name the trip from the destination address, e.g. "97 Walnut St,
  // Naugatuck, CT 06770" → "Trip to 97 Walnut St" ("Round Trip to..." when
  // the round-trip checkbox is on). Only overwrites tripName while it's
  // still empty or still matches the last value we generated, so a name
  // the user typed themselves is never clobbered.
  useEffect(() => {
    const streetPart = tripTo.split(",")[0]?.trim()
    if (!streetPart) return

    const autoName = `${isRoundTrip ? "Round Trip" : "Trip"} to ${streetPart}`
    setTripName((current) => (current === "" || current === tripNameAutoValue ? autoName : current))
    setTripNameAutoValue(autoName)
    // tripNameAutoValue is read, not depended on, so this only reacts to
    // address/round-trip changes rather than looping on its own updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripTo, isRoundTrip])

  const selectedIrsRate = findIrsRate(irsRates, irsRateId)
  const computedMileage = isRoundTrip ? (parseFloat(mileage) || 0) * 2 : parseFloat(mileage) || 0
  const computedReimbursement =
    computedMileage > 0 ? (computedMileage * (selectedIrsRate?.value ?? 0)).toFixed(2) : null

  const handleRegularSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setRegularError(null)
    if (!vendor.trim()) { setRegularError("Vendor name is required."); return }

    setIsSubmittingRegular(true)
    try {
      const res = await fetch("/api/receipts/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "X-Receiptly-Client": "web" },
        body: JSON.stringify({
          vendorName: vendor.trim(),
          description: description.trim() || null,
          totalAmount: amount ? parseFloat(amount) : null,
          receiptDate: date ? date.toISOString().split("T")[0] : null,
          groupId: regularGroupId || null,
          tags: regularTags.length > 0 ? regularTags : ["Manual Entry"],
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Failed to save entry")
      onSuccess(data.receipt)
      setVendor(""); setDescription(""); setAmount(""); setDate(undefined)
      setRegularGroupId(""); setRegularTags([])
    } catch (err) {
      setRegularError(err instanceof Error ? err.message : "Something went wrong")
    } finally {
      setIsSubmittingRegular(false)
    }
  }

  const handleMileageSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setMileageError(null)
    if (!tripName.trim()) { setMileageError("Trip name is required."); return }
    if (!mileage || isNaN(parseFloat(mileage)) || parseFloat(mileage) <= 0) {
      setMileageError("Please enter a valid mileage amount."); return
    }
    if (!selectedIrsRate) {
      setMileageError("Please select an IRS rate."); return
    }

    setIsSubmittingMileage(true)
    try {
      const totalMiles = computedMileage
      const reimbursementAmount = totalMiles * (selectedIrsRate?.value ?? 0)
      const noteParts = [
        tripFrom && tripTo ? `${tripFrom.trim()} → ${tripTo.trim()}` : null,
        selectedIrsRate ? formatIrsRateNote(totalMiles, selectedIrsRate) : null,
        isRoundTrip ? `(round trip from ${parseFloat(mileage)} mi)` : null,
      ].filter(Boolean)

      const res = await fetch("/api/receipts/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "X-Receiptly-Client": "web" },
        body: JSON.stringify({
          vendorName: "Mileage Reimbursement",
          description: tripName.trim() || null,
          totalAmount: parseFloat(reimbursementAmount.toFixed(2)),
          receiptDate: mileageDate ? mileageDate.toISOString().split("T")[0] : null,
          groupId: mileageGroupId || null,
          notes: [mileageDescription.trim(), ...noteParts].filter(Boolean).join(" | "),
          tags: mileageTags.length > 0 ? mileageTags : ["Mileage Entry"],
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Failed to save entry")
      onSuccess(data.receipt)
      setTripName(""); setTripNameAutoValue(null); setMileageDescription(""); setTripFrom(""); setTripTo("")
      setFromCoords(null); setToCoords(null); setCalculatedRoute(null)
      setMileage(""); setIrsRateId(getDefaultIrsRate(irsRates)?.id ?? ""); setIsRoundTrip(false); setMileageDate(undefined)
      setMileageGroupId(""); setMileageTags(["Mileage Entry"])
    } catch (err) {
      setMileageError(err instanceof Error ? err.message : "Something went wrong")
    } finally {
      setIsSubmittingMileage(false)
    }
  }

  const updateMileageDate = (selectedDate: Date) => {
    setMileageDate(selectedDate)
    const matchingRate = getIrsRateForDate(irsRates, selectedDate)
    if (matchingRate) setIrsRateId(matchingRate.id)
  }

  const DateField = ({
    label,
    value,
    open,
    onOpenChange,
    onApply,
    onClear,
  }: {
    label: string
    value: Date | undefined
    open: boolean
    onOpenChange: (open: boolean) => void
    onApply: (date: Date) => void
    onClear: () => void
  }) => (
    <div>
      <label className="mb-2 block text-sm font-medium text-muted-foreground">{label}</label>
      <div className="relative">
        <Input
          type="text"
          value={value ? format(value, "MM/dd/yyyy") : ""}
          placeholder="MM/DD/YYYY"
          onChange={(event) => {
            const parsed = new Date(event.target.value)
            if (!isNaN(parsed.getTime())) onApply(parsed)
          }}
          className="w-full pr-10"
        />
        <button
          type="button"
          aria-label="Choose date"
          onClick={() => onOpenChange(true)}
          className="absolute right-1 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground"
        >
          <CalendarIcon className="size-4" />
        </button>
      </div>
      <DatePickerDialog
        open={open}
        onOpenChange={onOpenChange}
        title={label}
        value={value}
        onApply={onApply}
        onClear={onClear}
      />
    </div>
  )

  // Reusable group selector UI
  const GroupSelector = ({
    value,
    onChange,
  }: {
    value: string
    onChange: (v: string) => void
  }) => (
    <div>
      <label className="mb-2 block text-sm font-medium text-muted-foreground">Group</label>
      <div className="flex flex-wrap items-center gap-2">
        {groups.map((group) => {
          const isSelected = group.id === value
          return (
            <button
              key={group.id}
              type="button"
              onClick={() => onChange(isSelected ? "" : group.id)}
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
    </div>
  )

  // Reusable tags UI
  const TagsField = ({
    tags,
    setTags,
    open,
    setOpen,
    knownTags,
    vendorName,
    expenseId,
  }: {
    tags: string[]
    setTags: (tags: string[]) => void
    open: boolean
    setOpen: (open: boolean) => void
    knownTags: string[]
    vendorName: string
    expenseId: string
  }) => (
    <div>
      <label className="mb-2 block text-sm font-medium text-muted-foreground">Tags</label>
      <div className="flex flex-wrap items-center gap-2">
        {tags.map((tag) => (
          <span
            key={tag}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full border bg-muted/40 py-2 pl-4 pr-2.5 text-base font-medium text-foreground md:min-h-0 md:py-1 md:pl-3 md:pr-2 md:text-sm"
          >
            <span className="max-w-[12rem] truncate">{tag}</span>
            <button
              type="button"
              onClick={() => setTags(tags.filter((existing) => existing !== tag))}
              className="rounded-full p-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:p-0.5"
              aria-label={`Remove tag ${tag}`}
            >
              <X className="size-4 md:size-3.5" />
            </button>
          </span>
        ))}
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={tags.length > 0 ? "Edit tags" : "Add tags"}
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-full border border-dashed bg-muted/40 text-muted-foreground transition-colors hover:border-solid hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:size-[30px]"
        >
          <Plus className="size-4 md:size-3.5" strokeWidth={2.5} />
        </button>
      </div>
      <ExpenseTagsDialog
        expense={open ? { id: expenseId, vendor_name: vendorName || null, tags } : null}
        knownTags={knownTags}
        onOpenChange={setOpen}
        onApply={setTags}
      />
    </div>
  )

  return (
    <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as "regular" | "mileage")} className="flex flex-col h-full min-h-0">
      {/* Sticky Header */}
      <div className={`shrink-0 border-b bg-background px-4 py-3 transition-colors duration-150 ${scrollEdges.top ? "border-border" : "border-transparent"}`}>
        <h2 className="mb-4 text-lg font-semibold">Manual Entry</h2>
        <TabsList className="w-full">
          <TabsTrigger value="regular" className="flex-1 gap-2">
            <PenLine className="size-4" />
            Regular Entry
          </TabsTrigger>
          <TabsTrigger value="mileage" className="flex-1 gap-2">
            <Car className="size-4" />
            Mileage Entry
          </TabsTrigger>
        </TabsList>
      </div>

      {/* Scrollable Content */}
      <div ref={scrollEdges.ref} onScroll={scrollEdges.onScroll} className="flex-1 overflow-y-auto px-6 py-4 min-h-0">
          {/* ── Regular Entry ── */}
          <TabsContent value="regular" className="mt-0">
            <form id="regular-form" onSubmit={handleRegularSubmit} className="space-y-6">
              {regularError && (
                <Alert variant="destructive">
                  <AlertDescription>{regularError}</AlertDescription>
                </Alert>
              )}

          {/* Vendor */}
          <div>
            <label className="mb-2 block text-sm font-medium text-muted-foreground">
              Vendor <span className="text-destructive">*</span>
            </label>
            <Input
              placeholder="e.g. Office Depot, Amazon"
              value={vendor}
              onChange={(e) => setVendor(e.target.value)}
              className="text-base"
              required
            />
          </div>

          {/* Total Amount */}
          <div>
            <label className="mb-2 block text-sm font-medium text-muted-foreground">Total Amount</label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">$</span>
              <Input
                type="number"
                min="0"
                step="0.01"
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                    className="pl-7"
              />
            </div>
          </div>

          <DateField
            label="Expense Date"
            value={date}
            open={isExpenseDateOpen}
            onOpenChange={setIsExpenseDateOpen}
            onApply={(selectedDate) => setDate(selectedDate)}
            onClear={() => setDate(undefined)}
          />

          {/* Group */}
          <GroupSelector value={regularGroupId} onChange={setRegularGroupId} />

          {/* Tags */}
          <TagsField
            tags={regularTags}
            setTags={setRegularTags}
            open={regularTagsOpen}
            setOpen={setRegularTagsOpen}
            knownTags={regularKnownTags}
            vendorName={vendor}
            expenseId="manual-regular"
          />

          {/* Notes */}
          <div>
            <label className="mb-2 block text-sm font-medium text-muted-foreground">Notes</label>
            <Input
              placeholder="e.g. Office supplies, lunch with client"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </form>
      </TabsContent>

          {/* ── Mileage Entry ── */}
          <TabsContent value="mileage" className="mt-0">
            <form id="mileage-form" onSubmit={handleMileageSubmit} className="space-y-6">
              {mileageError && (
                <Alert variant="destructive">
                  <AlertDescription>{mileageError}</AlertDescription>
                </Alert>
              )}

          {/* Trip Name */}
          <div>
            <label className="mb-2 block text-sm font-medium text-muted-foreground">
              Trip Name <span className="text-destructive">*</span>
            </label>
            <Input
              placeholder="e.g. Client site visit"
              value={tripName}
              onChange={(e) => setTripName(e.target.value)}
              className="text-base"
              required
            />
          </div>

          {/* Notes */}
          <div>
            <label className="mb-2 block text-sm font-medium text-muted-foreground">Notes</label>
            <Input
              placeholder="e.g. Meeting with John at downtown office"
              value={mileageDescription}
              onChange={(e) => setMileageDescription(e.target.value)}
            />
          </div>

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
            
            {/* Route calculation status */}
            {isCalculatingDistance && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />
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

            {/* Map - shown once at least one address coordinate is available */}
            <StaticMileageMap
              fromAddress={tripFrom}
              toAddress={tripTo}
              fromCoords={fromCoords}
              toCoords={toCoords}
              encodedPolyline={calculatedRoute?.encodedPolyline}
            />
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
              className="text-base"
              required
            />
          </div>

          {/* Round trip checkbox */}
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

          {/* IRS Tax Year */}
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
                  {computedMileage} miles × {formatIrsRatePreview(selectedIrsRate) || "$0/mi"}
                </span>
                <span className="font-semibold text-foreground">${computedReimbursement}</span>
              </div>
            </div>
          )}

          <DateField
            label="Date"
            value={mileageDate}
            open={isMileageDateOpen}
            onOpenChange={setIsMileageDateOpen}
            onApply={updateMileageDate}
            onClear={() => setMileageDate(undefined)}
          />

          {/* Group */}
          <GroupSelector value={mileageGroupId} onChange={setMileageGroupId} />

          {/* Tags */}
          <TagsField
            tags={mileageTags}
            setTags={setMileageTags}
            open={mileageTagsOpen}
            setOpen={setMileageTagsOpen}
            knownTags={mileageKnownTags}
            vendorName={tripName}
            expenseId="manual-mileage"
          />
        </form>
      </TabsContent>
      </div>

      {/* Sticky Footer */}
      <div className={`shrink-0 border-t bg-background px-4 py-3 transition-colors duration-150 ${scrollEdges.bottom ? "border-border" : "border-transparent"}`}>
        {activeTab === "regular" ? (
          <Button type="submit" form="regular-form" disabled={isSubmittingRegular} className="w-full">
            {isSubmittingRegular ? <><Loader2 className="mr-2 size-4 animate-spin" />Saving...</> : "Save Entry"}
          </Button>
        ) : (
          <Button type="submit" form="mileage-form" disabled={isSubmittingMileage} className="w-full">
            {isSubmittingMileage ? <><Loader2 className="mr-2 size-4 animate-spin" />Saving...</> : "Save Mileage Entry"}
          </Button>
        )}
      </div>
      <ExpenseGroupDialog
        open={groupOpen}
        onOpenChange={setGroupOpen}
        onCreated={(group) => {
          setGroups((current) => [...current, group].sort((a, b) => a.name.localeCompare(b.name)))
          if (activeTab === "regular") setRegularGroupId(group.id)
          else setMileageGroupId(group.id)
        }}
      />
    </Tabs>
  )
}
