"use client"

import type { ReactNode } from "react"
import { ChevronDown } from "lucide-react"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { cn } from "@/lib/utils"

interface EditableChipProps {
  label: string
  children: ReactNode
  className?: string
}

/**
 * An inline, sentence-embedded pill that opens a small popover for editing.
 * Used to make the AI-parsed alert summary feel like a set of adjustable
 * variables in a sentence rather than a rigid stack of form fields.
 */
export function EditableChip({ label, children, className }: EditableChipProps) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "group inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 font-semibold text-primary ring-1 ring-inset ring-primary/20 transition-colors hover:bg-primary/15 hover:ring-primary/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 data-[state=open]:bg-primary/15 data-[state=open]:ring-primary/40",
            className,
          )}
        >
          {label}
          <ChevronDown className="size-3 text-primary/60 transition-transform group-data-[state=open]:rotate-180" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-4" align="start">
        {children}
      </PopoverContent>
    </Popover>
  )
}
