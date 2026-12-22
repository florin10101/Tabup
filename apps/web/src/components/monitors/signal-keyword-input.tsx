"use client"

/**
 * Keyword input for a budget signal's scope. The user only types keywords
 * ("travel", "Home Depot", "fish"); whether each one is an exact vendor or a
 * broader concept - and which related terms it should also catch - is decided
 * by the model when the signal is saved.
 *
 * Keywords combine with OR - a receipt matches if it hits any of them.
 */

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react"
import { FolderOpen, Store, Tag, X } from "lucide-react"
import { Input } from "@/components/ui/input"
import { useSignalSuggestions } from "@/lib/monitors/use-signal-suggestions"
import type { SignalChip } from "@/lib/monitors/types"

type KeywordChip = Pick<SignalChip, "value"> & Partial<Pick<SignalChip, "kind" | "terms" | "resolved" | "exclude">>

interface SignalKeywordInputProps {
  chips: KeywordChip[]
  onChange: (chips: KeywordChip[]) => void
  placeholder?: string
  exclude?: boolean
  emptyHint?: string | null
}

function chipKey(chip: KeywordChip) {
  return `${chip.kind === "tag" || chip.kind === "group" ? chip.kind : "keyword"}:${chip.value.trim().toLowerCase()}`
}

export function SignalKeywordInput({
  chips,
  onChange,
  placeholder,
  exclude = false,
  emptyHint = "Leave blank to track all spending.",
}: SignalKeywordInputProps) {
  const [draft, setDraft] = useState("")
  const [showSuggestions, setShowSuggestions] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const { vendors, categories, groups } = useSignalSuggestions()

  const usedValues = new Set(chips.map(chipKey))
  const draftLower = draft.trim().toLowerCase()

  const matches = useMemo(() => {
    if (!draftLower) return []
    const all = [
      ...vendors.map((value) => ({ value, type: "vendor" as const })),
      ...categories.map((value) => ({ value, type: "tag" as const })),
      ...groups.map((value) => ({ value, type: "group" as const })),
    ]
    return all.filter((s) => s.value.toLowerCase().includes(draftLower)
      && !usedValues.has(chipKey({ value: s.value, kind: s.type === "vendor" ? undefined : s.type }))).slice(0, 6)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- usedValues is derived from chips each render
  }, [draftLower, vendors, categories, groups, chips])

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setShowSuggestions(false)
      }
    }
    document.addEventListener("mousedown", handleOutsideClick)
    return () => document.removeEventListener("mousedown", handleOutsideClick)
  }, [])

  function addChip(value: string, kind?: "tag" | "group") {
    const cleaned = value.trim()
    if (!cleaned || usedValues.has(chipKey({ value: cleaned, kind }))) {
      setDraft("")
      return
    }
    onChange([...chips, { value: cleaned, ...(kind ? { kind } : {}), ...(exclude ? { exclude: true } : {}) }])
    setDraft("")
    setShowSuggestions(false)
  }

  function commitDraft() {
    if (draft.trim()) addChip(draft)
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if ((e.key === "Enter" || e.key === ",") && !e.nativeEvent.isComposing) {
      e.preventDefault()
      commitDraft()
    } else if (e.key === "Backspace" && draft === "" && chips.length > 0) {
      onChange(chips.slice(0, -1))
    } else if (e.key === "Escape") {
      setShowSuggestions(false)
    }
  }

  function removeChip(chip: KeywordChip) {
    onChange(chips.filter((c) => c !== chip))
  }

  const hasSuggestions = showSuggestions && matches.length > 0

  return (
    <div className="flex flex-col gap-2">
      <div ref={containerRef} className="relative">
        <Input
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value)
            setShowSuggestions(true)
          }}
          onFocus={() => setShowSuggestions(true)}
          onKeyDown={handleKeyDown}
          onBlur={commitDraft}
          placeholder={chips.length === 0 ? (placeholder ?? "e.g. travel, Home Depot, fish…") : "Add another…"}
        />

        {hasSuggestions && (
          <div className="absolute top-full z-20 mt-1 w-full overflow-hidden rounded-lg border bg-popover py-1">
            {matches.map((m) => {
              const Icon = m.type === "vendor" ? Store : m.type === "tag" ? Tag : FolderOpen
              return (
                <button
                  key={`${m.type}-${m.value}`}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => addChip(m.value, m.type === "vendor" ? undefined : m.type)}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-muted"
                >
                  <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{m.value}</span>
                  {m.type !== "vendor" && (
                    <span className="shrink-0 text-xs text-muted-foreground">{m.type === "tag" ? "Tag" : "Group"}</span>
                  )}
                </button>
              )
            })}
          </div>
        )}
      </div>

      {chips.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {chips.map((chip) => (
            <li
              key={chipKey(chip)}
              className="flex max-w-full items-center gap-1 rounded-full border border-border bg-muted/40 py-1 pr-1.5 pl-3 text-sm"
            >
              {chip.exclude && <span className="shrink-0 text-muted-foreground">not</span>}
              {chip.kind === "tag" && <Tag className="size-3.5 shrink-0 text-muted-foreground" />}
              {chip.kind === "group" && <FolderOpen className="size-3.5 shrink-0 text-muted-foreground" />}
              <span className="truncate">{chip.value}</span>
              <button
                type="button"
                onClick={() => removeChip(chip)}
                className="shrink-0 rounded-full p-0.5 text-muted-foreground transition-colors hover:text-foreground"
              >
                <X className="size-3.5" />
                <span className="sr-only">Remove {chip.value}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {chips.length === 0 && emptyHint && <p className="text-xs text-muted-foreground">{emptyHint}</p>}
    </div>
  )
}
