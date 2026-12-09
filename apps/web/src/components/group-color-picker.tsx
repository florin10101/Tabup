"use client"

import { useEffect, useRef } from "react"

export const GROUP_COLORS = [
  '#ef4444', '#dc2626', '#f97316', '#ea580c', '#f59e0b', '#eab308', '#84cc16', '#22c55e',
  '#10b981', '#14b8a6', '#06b6d4', '#0ea5e9', '#3b82f6', '#6366f1', '#8b5cf6', '#a855f7',
  '#c026d3', '#d946ef', '#ec4899', '#f43f5e', '#78716c', '#64748b', '#1e293b', '#0f172a'
]

export function GroupColorPicker({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const selectedRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    // Scroll selected color into view on mobile
    if (selectedRef.current && scrollRef.current) {
      const container = scrollRef.current
      const selected = selectedRef.current
      const containerRect = container.getBoundingClientRect()
      const selectedRect = selected.getBoundingClientRect()

      // Check if selected is outside visible area
      if (selectedRect.left < containerRect.left || selectedRect.right > containerRect.right) {
        selected.scrollIntoView({ behavior: 'instant', inline: 'center', block: 'nearest' })
      }
    }
  }, [value])

  return (
    <div className="rounded-lg border p-2 overflow-visible">
      <div
        ref={scrollRef}
        className="flex gap-3 overflow-x-auto py-1 px-1 md:grid md:grid-cols-8 md:gap-2 md:overflow-visible"
      >
        {GROUP_COLORS.map((color) => (
          <button
            key={color}
            ref={value === color ? selectedRef : undefined}
            type="button"
            onClick={() => onChange(color)}
            className={`size-9 md:size-7 shrink-0 rounded-full transition-all ${value === color ? 'ring-2 ring-offset-2 ring-foreground' : 'hover:scale-110'}`}
            style={{ backgroundColor: color }}
          />
        ))}
      </div>
    </div>
  )
}
