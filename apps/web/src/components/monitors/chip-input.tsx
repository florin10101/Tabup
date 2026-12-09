"use client"

/**
 * A sentence-embedded chip that turns into a real <input> in place when
 * clicked - no popover step in between. Commits on blur/Enter, cancels on
 * Escape. Used by IntentSummary for single-value fields (amount, dates,
 * days-before, name).
 */

import { useEffect, useRef, useState } from "react"
import { cn } from "@/lib/utils"

export function ChipInput({
  value,
  display,
  onCommit,
  type = "text",
  inputMode,
  min,
  max,
  placeholder,
  className,
}: {
  value: string
  display: string
  onCommit: (value: string) => void
  type?: "text" | "number" | "date"
  inputMode?: "decimal" | "numeric" | "text"
  min?: number
  max?: number
  placeholder?: string
  className?: string
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!editing) return
    setDraft(value)
    const frame = requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
    })
    return () => cancelAnimationFrame(frame)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing])

  function commit() {
    setEditing(false)
    if (draft !== value) onCommit(draft)
  }

  if (editing) {
    return (
      <input
        ref={inputRef}
        type={type}
        inputMode={inputMode}
        min={min}
        max={max}
        placeholder={placeholder}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault()
            commit()
          } else if (e.key === "Escape") {
            e.preventDefault()
            setEditing(false)
          }
        }}
        className={cn(
          "inline-block w-auto min-w-[3.5rem] max-w-[11rem] rounded-full bg-primary/15 px-2.5 py-1 align-baseline font-semibold text-primary ring-2 ring-primary/40 focus:outline-none",
          className,
        )}
      />
    )
  }

  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      className={cn(
        "inline-flex items-center rounded-full bg-primary/10 px-2.5 py-1 font-semibold text-primary ring-1 ring-inset ring-primary/20 transition-colors hover:bg-primary/15 hover:ring-primary/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50",
        className,
      )}
    >
      {display}
    </button>
  )
}
