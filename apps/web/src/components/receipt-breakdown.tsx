
import { useState } from "react"
import { Plus, X, Trash2 } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { LineItem, TaxLine, sumTaxLines } from "@/lib/receipt-schema"
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogConfirm,
  ResponsiveDialogContent,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog"

// Display label for quantity units
const getUnitLabel = (unit: string) => {
  const labels: Record<string, string> = {
    qty: "Qty",
    gal: "Gal",
    lb: "lb",
    oz: "oz",
    kg: "kg",
    g: "g",
    L: "L",
    mL: "mL",
    ft: "ft",
    in: "in",
    yd: "yd",
    m: "m",
  }
  return labels[unit] || unit
}

interface ReceiptBreakdownProps {
  items: LineItem[]
  subtotal: number | null
  taxAmount: number | null
  taxLines?: TaxLine[]
  tipAmount: number | null
  onItemsChange: (items: LineItem[]) => void
  onSubtotalChange: (v: number | null) => void
  onTaxChange: (v: number | null) => void
  onTaxLinesChange?: (lines: TaxLine[]) => void
  onTipChange: (v: number | null) => void
  onTotalChange: (total: string) => void
}

function taxLineLabel(line: TaxLine, index: number, count: number) {
  const name = line.name?.trim()
  if (name) return name
  return count > 1 ? `Tax ${index + 1}` : "Tax"
}

export function ReceiptBreakdown({
  items,
  subtotal,
  taxAmount,
  taxLines = [],
  tipAmount,
  onItemsChange,
  onSubtotalChange,
  onTaxChange,
  onTaxLinesChange,
  onTipChange,
  onTotalChange,
}: ReceiptBreakdownProps) {
  const [editingIndex, setEditingIndex] = useState<number | null>(null)

  const calculatedSubtotal = items.reduce((sum, item) => {
    const discountTotal = (item.discounts || []).reduce((d, disc) => d + (disc.amount || 0), 0)
    return sum + (item.total || 0) - discountTotal
  }, 0)

  const separateTaxes = taxLines.length > 1
  const effectiveTax = separateTaxes ? sumTaxLines(taxLines) : taxAmount
  const calculatedTotal = calculatedSubtotal + (effectiveTax || 0) + (tipAmount || 0)

  const syncTotals = (newItems: LineItem[], newTax?: number | null, newTip?: number | null) => {
    const newSubtotal = newItems.reduce((sum, item) => {
      const discountTotal = (item.discounts || []).reduce((d, disc) => d + (disc.amount || 0), 0)
      return sum + (item.total || 0) - discountTotal
    }, 0)
    onSubtotalChange(newSubtotal)
    const tax = newTax !== undefined ? newTax : effectiveTax
    const tip = newTip !== undefined ? newTip : tipAmount
    onTotalChange((newSubtotal + (tax || 0) + (tip || 0)).toFixed(2))
  }

  const updateItem = (index: number, updates: Partial<LineItem>) => {
    const newItems = items.map((item, i) => (i === index ? { ...item, ...updates } : item))
    onItemsChange(newItems)
    syncTotals(newItems)
  }

  const removeItem = (index: number) => {
    const newItems = items.filter((_, i) => i !== index)
    onItemsChange(newItems)
    syncTotals(newItems)
    setEditingIndex(null)
  }

  const addItem = () => {
    const newItem: LineItem = { name: "", quantity: 1, quantityUnit: "qty", unitPrice: 0, total: 0, isDiscount: false, discounts: null, categoryTags: null }
    const newItems = [...items, newItem]
    onItemsChange(newItems)
    setEditingIndex(newItems.length - 1)
  }

  const addDiscount = (itemIndex: number) => {
    const item = items[itemIndex]
    updateItem(itemIndex, { discounts: [...(item.discounts || []), { name: "", amount: 0 }] })
  }

  const updateDiscount = (itemIndex: number, discIndex: number, field: 'name' | 'amount', value: string) => {
    const item = items[itemIndex]
    const discounts = [...(item.discounts || [])]
    discounts[discIndex] = { ...discounts[discIndex], [field]: field === 'amount' ? parseFloat(value) || 0 : value }
    updateItem(itemIndex, { discounts })
  }

  const removeDiscount = (itemIndex: number, discIndex: number) => {
    const item = items[itemIndex]
    const discounts = (item.discounts || []).filter((_, i) => i !== discIndex)
    updateItem(itemIndex, { discounts: discounts.length > 0 ? discounts : null })
  }

  const handleTaxChange = (value: number | null) => {
    if (taxLines.length === 1) {
      onTaxLinesChange?.([{ ...taxLines[0], amount: value ?? 0 }])
    }
    onTaxChange(value)
    syncTotals(items, value, undefined)
  }

  const handleTaxLineChange = (index: number, value: number | null) => {
    const next = taxLines.map((line, i) => (i === index ? { ...line, amount: value ?? 0 } : line))
    onTaxLinesChange?.(next)
    const sum = sumTaxLines(next)
    onTaxChange(sum)
    syncTotals(items, sum, undefined)
  }

  const handleTipChange = (value: number | null) => {
    onTipChange(value)
    syncTotals(items, undefined, value)
  }

  const editingItem = editingIndex !== null ? items[editingIndex] : null
  const editingDiscounts = editingItem?.discounts || []

  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium text-muted-foreground">Breakdown</h3>
      <div className="rounded-xl border bg-card p-1.5">
        {/* Line items list */}
        <div className="space-y-0.5">
          {items.map((item, idx) => {
            const discounts = item.discounts || []
            const discountTotal = discounts.reduce((sum, d) => sum + (d.amount || 0), 0)
            const finalPrice = (item.total || 0) - discountTotal

            return (
              <button
                key={idx}
                type="button"
                onClick={() => setEditingIndex(idx)}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-muted/50"
              >
                <span className="flex-1 truncate text-sm">
                  {item.name || "Untitled item"}
                  {item.quantity > 1 && <span className="ml-1 text-muted-foreground">×{item.quantity}</span>}
                </span>
                {discountTotal > 0 && <span className="text-xs text-success">-${discountTotal.toFixed(2)}</span>}
                <span className="text-sm tabular-nums">${finalPrice.toFixed(2)}</span>
              </button>
            )
          })}
        </div>

        {/* Add item */}
        <div className="p-1.5 pt-1">
          <button
            type="button"
            onClick={addItem}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-muted-foreground/25 py-2.5 text-sm text-muted-foreground transition-colors hover:border-muted-foreground/50 hover:text-foreground"
          >
            <Plus className="size-4" />
            Add item
          </button>
        </div>

        {/* Summary */}
        <div className="border-t mx-1.5 px-1.5 pt-3 pb-1.5 space-y-2">
          {items.length > 0 && (
            <div className="flex items-center justify-between text-sm text-muted-foreground">
              <span>Subtotal</span>
              <span className="tabular-nums">${calculatedSubtotal.toFixed(2)}</span>
            </div>
          )}

          {separateTaxes ? (
            taxLines.map((line, idx) => (
              <div key={`${line.name}-${idx}`} className="flex items-center justify-between gap-3">
                <label htmlFor={`breakdown-tax-${idx}`} className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
                  {taxLineLabel(line, idx, taxLines.length)}
                </label>
                <div className="relative w-24 shrink-0">
                  <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">$</span>
                  <Input
                    id={`breakdown-tax-${idx}`}
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    value={line.amount ?? ""}
                    onChange={(e) => handleTaxLineChange(idx, e.target.value ? parseFloat(e.target.value) : null)}
                    className="h-9 pl-6 text-right text-sm tabular-nums"
                  />
                </div>
              </div>
            ))
          ) : (
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="breakdown-tax" className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
                {taxLines.length === 1 ? taxLineLabel(taxLines[0], 0, 1) : "Tax"}
              </label>
              <div className="relative w-24 shrink-0">
                <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">$</span>
                <Input
                  id="breakdown-tax"
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0.00"
                  value={taxAmount ?? ""}
                  onChange={(e) => handleTaxChange(e.target.value ? parseFloat(e.target.value) : null)}
                  className="h-9 pl-6 text-right text-sm tabular-nums"
                />
              </div>
            </div>
          )}

          <div className="flex items-center justify-between">
            <label htmlFor="breakdown-tip" className="text-sm text-muted-foreground">Tip</label>
            <div className="relative w-24">
              <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">$</span>
              <Input
                id="breakdown-tip"
                type="number"
                step="0.01"
                min="0"
                placeholder="0.00"
                value={tipAmount ?? ""}
                onChange={(e) => handleTipChange(e.target.value ? parseFloat(e.target.value) : null)}
                className="h-9 pl-6 text-right text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="flex items-center justify-between border-t pt-2 text-sm font-medium">
            <span>Total</span>
            <span className="tabular-nums">${calculatedTotal.toFixed(2)}</span>
          </div>
        </div>
      </div>

      {/* Line Item Editor Modal */}
      <ResponsiveDialog open={editingIndex !== null} onOpenChange={(open) => !open && setEditingIndex(null)}>
        <ResponsiveDialogContent>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>
              {editingItem && editingItem.name ? "Edit Item" : "Add Item"}
            </ResponsiveDialogTitle>
          </ResponsiveDialogHeader>
          {editingItem && editingIndex !== null && (
            <>
              <ResponsiveDialogBody>
                {/* Item name */}
                <Input
                  placeholder="Item name"
                  value={editingItem.name}
                  onChange={(e) => updateItem(editingIndex, { name: e.target.value })}
                  className="h-10"
                  autoComplete="one-time-code"
                  autoFocus
                />

              {/* Qty / Unit / Total */}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="mb-1.5 block text-xs text-muted-foreground">
                    {getUnitLabel(editingItem.quantityUnit || "qty")}
                  </label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    value={editingItem.quantity || ""}
                    onChange={(e) => {
                      const qty = parseFloat(e.target.value) || 1
                      updateItem(editingIndex, { quantity: qty, total: Math.round(editingItem.unitPrice * qty * 100) / 100 })
                    }}
                    className="h-10"
                    autoComplete="one-time-code"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs text-muted-foreground">Unit $</label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    value={editingItem.unitPrice || ""}
                    onChange={(e) => {
                      const price = parseFloat(e.target.value) || 0
                      updateItem(editingIndex, { unitPrice: price, total: Math.round(price * editingItem.quantity * 100) / 100 })
                    }}
                    className="h-10"
                    autoComplete="one-time-code"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs text-muted-foreground">Total</label>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    value={editingItem.total || ""}
                    onChange={(e) => updateItem(editingIndex, { total: parseFloat(e.target.value) || 0 })}
                    className="h-10"
                    autoComplete="one-time-code"
                  />
                </div>
              </div>

              {/* Discounts */}
              {editingDiscounts.length > 0 && (
                <div className="space-y-2">
                  <label className="block text-xs text-muted-foreground">Discounts</label>
                  {editingDiscounts.map((discount, dIdx) => (
                    <div key={dIdx} className="flex items-center gap-2">
                      <Input
                        placeholder="Discount name"
                        value={discount.name}
                        onChange={(e) => updateDiscount(editingIndex, dIdx, 'name', e.target.value)}
                        className="h-10 flex-1"
                        autoComplete="one-time-code"
                      />
                      <div className="relative w-24 shrink-0">
                        <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-success">-$</span>
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          value={discount.amount || ""}
                          onChange={(e) => updateDiscount(editingIndex, dIdx, 'amount', e.target.value)}
                          className="h-10 pl-7"
                          autoComplete="one-time-code"
                        />
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => removeDiscount(editingIndex, dIdx)}
                        className="size-10 shrink-0 text-muted-foreground hover:text-destructive"
                      >
                        <X className="size-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              {/* Add discount */}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => addDiscount(editingIndex)}
                className="w-full"
              >
                <Plus className="mr-1.5 size-4" />
                Add Discount
              </Button>
              </ResponsiveDialogBody>

              <ResponsiveDialogFooter>
                <Button
                  type="button"
                  variant="trash"
                  size="icon"
                  onClick={() => removeItem(editingIndex)}
                  title="Delete item"
                >
                  <Trash2 className="size-4" />
                </Button>
                <ResponsiveDialogConfirm label="Done" onClick={() => setEditingIndex(null)} />
              </ResponsiveDialogFooter>
            </>
          )}
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </div>
  )
}
