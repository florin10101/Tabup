"use client"

import * as React from "react"

import { cn } from "@/lib/utils"

// A fixed item height (32px) plus the container's p-1 gives a 40px control, and a
// transparent inactive border keeps it identical when the selection changes —
// only the active item's pill and outline appear.
const itemBase =
  "inline-flex h-8 items-center justify-center rounded-full border px-3 text-sm font-semibold transition-colors"

export function segmentedItemClassName(active: boolean, className?: string) {
  return cn(
    itemBase,
    active
      ? "border-border bg-background text-foreground dark:border-input"
      : "border-transparent text-muted-foreground hover:text-foreground",
    className,
  )
}

type SegmentedControlOption<T extends string> = {
  value: T
  label: React.ReactNode
  ariaLabel?: string
}

type SegmentedControlProps<T extends string> = {
  options: readonly SegmentedControlOption<T>[]
  value: T | null | undefined
  onChange: (value: T) => void
  "aria-label"?: string
  // Stretch to the container on every breakpoint (default is full width on
  // mobile, shrink-to-fit from md up).
  fullWidth?: boolean
  className?: string
  itemClassName?: string
  // Extra items rendered after the options, e.g. a popover trigger. Style them
  // with `segmentedItemClassName` so they match.
  children?: React.ReactNode
}

// Segmented pill control used for the Activity/Signals switcher and the signal
// time-span picker.
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  "aria-label": ariaLabel,
  fullWidth = false,
  className,
  itemClassName,
  children,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        "flex w-full items-center gap-0.5 rounded-full bg-muted p-1",
        !fullWidth && "md:inline-flex md:w-auto",
        className,
      )}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          aria-selected={value === option.value}
          aria-label={option.ariaLabel}
          onClick={() => onChange(option.value)}
          className={segmentedItemClassName(
            value === option.value,
            cn("min-w-0 flex-1", !fullWidth && "md:flex-none", itemClassName),
          )}
        >
          {option.label}
        </button>
      ))}
      {children}
    </div>
  )
}
