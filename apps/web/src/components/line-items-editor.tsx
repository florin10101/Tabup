
import { useEffect, useRef } from "react"
import { X, Plus } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { LineItem, ItemDiscount } from "@/lib/receipt-schema"

interface LineItemsEditorProps {
  items: LineItem[]
  subtotal: number | null
  taxAmount: number | null
  tipAmount: number | null
  onItemsChange: (items: LineItem[]) => void
  onSubtotalChange: (v: number | null) => void
  onTaxChange: (v: number | null) => void
  onTipChange: (v: number | null) => void
  onTotalChange: (total: string) => void
}

export function LineItemsEditor({
  items,
  subtotal,
  taxAmount,
  tipAmount,
  onItemsChange,
  onSubtotalChange,
  onTaxChange,
  onTipChange,
  onTotalChange,
}: LineItemsEditorProps) {
  // Track if user has interacted with line items (to avoid overwriting initial total)
  const hasUserInteracted = useRef(false)

  // Calculate subtotal from line items (including discounts)
  const calculatedSubtotal = items.reduce((sum, item) => {
    const itemTotal = item.total
    const totalDiscounts = (item.discounts || []).reduce((d, disc) => d + disc.amount, 0)
    return sum + itemTotal - totalDiscounts
  }, 0)
  const effectiveSubtotal = subtotal ?? calculatedSubtotal

  // Calculate total = subtotal + tax + tip
  const calculatedTotal = effectiveSubtotal + (taxAmount || 0) + (tipAmount || 0)

  // Auto-update total when values change, but only after user interacts
  useEffect(() => {
    if (hasUserInteracted.current && (items.length > 0 || taxAmount !== null || tipAmount !== null)) {
      onTotalChange(calculatedTotal.toFixed(2))
    }
  }, [calculatedTotal, items.length, taxAmount, tipAmount, onTotalChange])

  const updateItem = (index: number, field: keyof LineItem, value: string | number) => {
    hasUserInteracted.current = true
    const updated = [...items]
    if (field === "name" || field === "quantityUnit") {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (updated[index] as any)[field] = value as string
    } else if (field !== "discounts" && field !== "isDiscount") {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (updated[index] as any)[field] = typeof value === "string" ? parseFloat(value) || 0 : value
    }
    onItemsChange(updated)
  }

  const addItem = () => {
    hasUserInteracted.current = true
    onItemsChange([...items, { name: "", quantity: 1, quantityUnit: "qty", unitPrice: 0, total: 0, isDiscount: false, discounts: null, categoryTags: null }])
  }

  const removeItem = (index: number) => {
    hasUserInteracted.current = true
    onItemsChange(items.filter((_, i) => i !== index))
  }

  const addDiscount = (itemIndex: number) => {
    hasUserInteracted.current = true
    const updated = [...items]
    const currentDiscounts = updated[itemIndex].discounts || []
    updated[itemIndex] = {
      ...updated[itemIndex],
      discounts: [...currentDiscounts, { name: "", amount: 0 }]
    }
    onItemsChange(updated)
  }

  const updateDiscount = (itemIndex: number, discountIndex: number, field: keyof ItemDiscount, value: string | number) => {
    hasUserInteracted.current = true
    const updated = [...items]
    const discounts = [...(updated[itemIndex].discounts || [])]
    if (field === 'name') {
      discounts[discountIndex] = { ...discounts[discountIndex], name: value as string }
    } else {
      const numValue = typeof value === 'string' ? parseFloat(value) || 0 : value
      discounts[discountIndex] = { ...discounts[discountIndex], amount: numValue }
    }
    updated[itemIndex] = { ...updated[itemIndex], discounts }
    onItemsChange(updated)
  }

  const removeDiscount = (itemIndex: number, discountIndex: number) => {
    hasUserInteracted.current = true
    const updated = [...items]
    const discounts = (updated[itemIndex].discounts || []).filter((_, i) => i !== discountIndex)
    updated[itemIndex] = { ...updated[itemIndex], discounts: discounts.length > 0 ? discounts : null }
    onItemsChange(updated)
  }

  const handleTaxChange = (v: number | null) => {
    hasUserInteracted.current = true
    onTaxChange(v)
  }

  const handleTipChange = (v: number | null) => {
    hasUserInteracted.current = true
    onTipChange(v)
  }

  const calcTotal = (price: number, qty: number) =>
    Math.round(price * qty * 100) / 100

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
    return labels[unit] || "Qty"
  }

  // Dashed "add" button used for item, tax, tip
  const DashedAddButton = ({ label, onClick }: { label: string; onClick: () => void }) => (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-muted-foreground/25 py-2.5 text-sm text-muted-foreground transition-colors hover:border-muted-foreground/50 hover:text-foreground"
    >
      <Plus className="size-3.5" />
      {label}
    </button>
  )

  return (
    <div className="space-y-3">
      {/* Existing line items */}
      {items.map((item, idx) => {
        const discounts = item.discounts || []
        const totalDiscounts = discounts.reduce((sum, d) => sum + d.amount, 0)
        const finalPrice = item.total - totalDiscounts

        return (
          <div
            key={idx}
            className="rounded-lg border bg-background p-3"
          >
            {/* Header: Item name + Delete button */}
            <div className="mb-3 flex items-start gap-2">
              <Input
                placeholder="Item name"
                value={item.name}
                onChange={(e) => updateItem(idx, "name", e.target.value)}
                className="flex-1 text-sm font-medium"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => removeItem(idx)}
                className="shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                aria-label="Remove item"
              >
                <X className="size-4" />
              </Button>
            </div>

            {/* Pricing row - stacks on mobile */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {/* Quantity */}
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">
                  {getUnitLabel(item.quantityUnit || "qty")}
                </label>
                <Input
                  type="number"
                  step="1"
                  min="1"
                  value={item.quantity || ""}
                  onChange={(e) => {
                    const qty = parseFloat(e.target.value) || 1
                    updateItem(idx, "quantity", qty)
                    updateItem(idx, "total", calcTotal(item.unitPrice, qty))
                  }}
                  className="h-9"
                />
              </div>

              {/* Unit Price */}
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">Unit Price</label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">$</span>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    value={item.unitPrice || ""}
                    onChange={(e) => {
                      const price = parseFloat(e.target.value) || 0
                      updateItem(idx, "unitPrice", price)
                      updateItem(idx, "total", calcTotal(price, item.quantity))
                    }}
                    className="h-9 pl-6"
                  />
                </div>
              </div>

              {/* Item Total */}
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">Item Total</label>
                <div className={`flex h-9 items-center rounded-md border bg-muted/30 px-2.5 text-sm ${totalDiscounts > 0 ? 'text-muted-foreground line-through' : 'font-medium'}`}>
                  ${item.total.toFixed(2)}
                </div>
              </div>

              {/* Final Price (after discounts) */}
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">Final Price</label>
                <div className={`flex h-9 items-center rounded-md border px-2.5 text-sm font-medium ${totalDiscounts > 0 ? 'border-success/30 bg-success/10 text-success' : 'bg-muted/30'}`}>
                  ${finalPrice.toFixed(2)}
                </div>
              </div>
            </div>

            {/* Discounts section */}
            {discounts.length > 0 && (
              <div className="mt-3 space-y-2 border-t pt-3">
                <span className="text-xs font-medium text-muted-foreground">Discounts</span>
                {discounts.map((discount, discIdx) => (
                  <div key={discIdx} className="flex items-center gap-2">
                    <Input
                      placeholder="Discount name"
                      value={discount.name}
                      onChange={(e) => updateDiscount(idx, discIdx, 'name', e.target.value)}
                      className="h-8 flex-1 text-sm"
                    />
                    <div className="relative w-24 shrink-0">
                      <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">-$</span>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0.00"
                        value={discount.amount || ""}
                        onChange={(e) => updateDiscount(idx, discIdx, 'amount', e.target.value)}
                        className="h-8 pl-6 text-sm"
                      />
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => removeDiscount(idx, discIdx)}
                      className="size-8 shrink-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      aria-label="Remove discount"
                    >
                      <X className="size-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            )}

            {/* Add discount button */}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => addDiscount(idx)}
              className="mt-3 h-auto px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
            >
              Add discount
            </Button>
          </div>
        )
      })}

      {/* Add item dashed button - always visible */}
      <DashedAddButton label="Add item" onClick={addItem} />

      {/* Subtotal - auto-calculated from line items, shown if items exist */}
      {items.length > 0 && (
        <div className="flex items-center justify-between rounded-lg bg-muted/30 px-3 py-2 text-sm">
          <span className="text-muted-foreground">Subtotal</span>
          <span className="font-medium">${calculatedSubtotal.toFixed(2)}</span>
        </div>
      )}

      {/* Tax - dashed button until added */}
      {taxAmount !== null ? (
        <div className="flex items-center gap-2">
          <div className="flex-1">
            <label className="mb-2 block text-sm font-medium text-muted-foreground">Tax</label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">$</span>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={taxAmount || ""}
                onChange={(e) => handleTaxChange(parseFloat(e.target.value) || null)}
                placeholder="0.00"
                className="pl-7"
              />
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => handleTaxChange(null)}
            className="mt-5 size-8 text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" />
          </Button>
        </div>
      ) : (
        <DashedAddButton label="Add tax" onClick={() => handleTaxChange(0)} />
      )}

      {/* Tip - dashed button until added */}
      {tipAmount !== null ? (
        <div className="flex items-center gap-2">
          <div className="flex-1">
            <label className="mb-2 block text-sm font-medium text-muted-foreground">Tip</label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">$</span>
              <Input
                type="number"
                step="0.01"
                min="0"
                value={tipAmount || ""}
                onChange={(e) => handleTipChange(parseFloat(e.target.value) || null)}
                placeholder="0.00"
                className="pl-7"
              />
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => handleTipChange(null)}
            className="mt-5 size-8 text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" />
          </Button>
        </div>
      ) : (
        <DashedAddButton label="Add tip" onClick={() => handleTipChange(0)} />
      )}
    </div>
  )
}
