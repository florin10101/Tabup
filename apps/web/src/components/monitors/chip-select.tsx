"use client"

/**
 * A sentence-embedded chip that IS a real select trigger - clicking it opens
 * the dropdown directly, with no intermediate popover step. Used by
 * IntentSummary for single-choice fields (period, scope type, cadence).
 */

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { cn } from "@/lib/utils"

export function ChipSelect({
  value,
  onChange,
  options,
  className,
}: {
  value: string
  onChange: (value: string) => void
  options: { value: string; label: string }[]
  className?: string
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger
        className={cn(
          "h-auto min-h-0 w-fit gap-1 rounded-full border-0 bg-primary/10 px-2.5 py-1 font-semibold text-primary shadow-none ring-1 ring-inset ring-primary/20 transition-colors hover:bg-primary/15 hover:ring-primary/35 focus-visible:ring-2 focus-visible:ring-primary/50 data-[state=open]:bg-primary/15 data-[state=open]:ring-primary/40 [&_svg]:text-primary/60",
          className,
        )}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="start">
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
