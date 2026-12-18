"use client"

import { cn } from "@/lib/utils"
import { NativeSlot, NativeSlotGroup } from "@/components/native/native-slot"

interface PillTabOption<T extends string> {
  id: T
  label: string
  count?: number
  /** SF Symbol shown by the native control. */
  symbol?: string
}

interface PillTabsProps<T extends string> {
  options: readonly PillTabOption<T>[]
  value: T
  onChange: (value: T) => void
  "aria-label": string
  className?: string
  /** Publishes each option as a native slot in this group (ids `${slotGroup}.${id}`). */
  slotGroup?: string
}

/** Outline pill with a filled selected option, used for the All / Trackers / Reminders filter. */
export function PillTabs<T extends string>({
  options,
  value,
  onChange,
  "aria-label": ariaLabel,
  className,
  slotGroup,
}: PillTabsProps<T>) {
  const containerClassName = cn(
    "flex h-10 w-full items-center rounded-full border border-border bg-background px-1 md:w-auto",
    className,
  )
  const items = (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] md:flex-none [&::-webkit-scrollbar]:hidden"
    >
      {options.map((option, index) => {
        const button = (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={value === option.id}
            onClick={() => onChange(option.id)}
            className={cn(
              "flex h-8 min-w-0 flex-1 basis-0 items-center justify-center rounded-full px-2.5 text-xs font-medium transition-colors md:flex-none md:basis-auto",
              value === option.id
                ? "bg-foreground text-background"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {option.label}
            {option.count !== undefined && (
              <span className="ml-1.5 tabular-nums opacity-70">{option.count}</span>
            )}
          </button>
        )
        if (!slotGroup) return button
        const label = option.count !== undefined ? `${option.label} ${option.count}` : option.label
        return (
          <NativeSlot
            key={option.id}
            id={`${slotGroup}.${option.id}`}
            group={slotGroup}
            order={index}
            label={label}
            symbol={option.symbol}
            selected={value === option.id}
            outline={false}
            onPress={() => onChange(option.id)}
          >
            {button}
          </NativeSlot>
        )
      })}
    </div>
  )
  if (!slotGroup) {
    return <div className={containerClassName}>{items}</div>
  }
  return (
    <NativeSlotGroup id={slotGroup} group={slotGroup} className={containerClassName}>
      {items}
    </NativeSlotGroup>
  )
}
