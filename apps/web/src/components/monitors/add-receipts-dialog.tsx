"use client"

import { useMemo, useState } from "react"
import { toast } from "sonner"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogConfirm,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog"
import { effectiveDate } from "@/lib/monitors/engine"
import { matchesBasicSearch } from "@/lib/search/basic-search"
import { addReceiptsToMonitorRequest, useReceiptPicker } from "@/lib/monitors/use-monitors"

interface AddReceiptsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  monitorId: string
  /** The date window being reviewed; only expenses inside it can be added. */
  window: { from: string | null; to: string | null }
  /** Expenses already listed, which are not offered again. */
  existingIds: Set<string>
  onAdded: () => void
}

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })

export function AddReceiptsDialog({ open, onOpenChange, monitorId, window, existingIds, onAdded }: AddReceiptsDialogProps) {
  const { receipts, isLoading } = useReceiptPicker(open)
  const [query, setQuery] = useState("")
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [saving, setSaving] = useState(false)

  const options = useMemo(() => {
    return receipts.filter((receipt) => {
      if (existingIds.has(receipt.id) || receipt.processing_status === "processing") return false
      if (receipt.duplicate_status === "duplicate") return false
      const date = effectiveDate(receipt)
      if (!date) return false
      if (window.from && date < window.from) return false
      if (window.to && date > window.to) return false
      return matchesBasicSearch(
        [
          receipt.vendor_name,
          receipt.notes,
          ...(receipt.tags ?? []),
          receipt.total_amount !== null ? receipt.total_amount.toFixed(2) : null,
          receipt.receipt_date,
        ],
        query,
      )
    })
  }, [receipts, existingIds, window.from, window.to, query])

  const close = (next: boolean) => {
    if (!next) {
      setSelected(new Set())
      setQuery("")
    }
    onOpenChange(next)
  }

  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })

  const save = async () => {
    setSaving(true)
    try {
      await addReceiptsToMonitorRequest(monitorId, [...selected])
      toast.success(selected.size === 1 ? "Expense added" : `${selected.size} expenses added`)
      onAdded()
      close(false)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not add expenses")
    } finally {
      setSaving(false)
    }
  }

  return (
    <ResponsiveDialog open={open} onOpenChange={close}>
      <ResponsiveDialogContent height="tall">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Add expenses</ResponsiveDialogTitle>
          <ResponsiveDialogDescription srOnly>Choose expenses to count toward this signal.</ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <ResponsiveDialogBody>
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search expenses..."
            aria-label="Search expenses"
            autoComplete="off"
            data-1p-ignore
            data-lpignore="true"
          />
          {isLoading ? (
            <p className="text-center text-sm text-muted-foreground">Loading expenses…</p>
          ) : options.length === 0 ? (
            <p className="text-center text-sm text-muted-foreground">
              No other expenses in this period{query ? " match your search" : ""}.
            </p>
          ) : (
            <ul className="flex flex-col">
              {options.map((receipt) => (
                <li key={receipt.id}>
                  <label className="flex cursor-pointer items-center gap-3 py-2">
                    <Checkbox checked={selected.has(receipt.id)} onCheckedChange={() => toggle(receipt.id)} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm font-medium">{receipt.vendor_name || "Unknown vendor"}</span>
                      <span className="text-xs text-muted-foreground">{effectiveDate(receipt)}</span>
                    </span>
                    <span className="shrink-0 text-sm tabular-nums">{money.format(receipt.total_amount ?? 0)}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </ResponsiveDialogBody>
        <ResponsiveDialogFooter>
          <span className="text-sm text-muted-foreground">{selected.size} selected</span>
          <ResponsiveDialogConfirm label="Add expenses" onClick={save} loading={saving} disabled={selected.size === 0} />
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
