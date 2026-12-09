"use client"

import { useState } from "react"
import { X } from "lucide-react"
import { toast } from "sonner"
import { Input } from "@/components/ui/input"
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogBody,
  ResponsiveDialogFooter,
  ResponsiveDialogTitle,
  ResponsiveDialogDescription,
  ResponsiveDialogConfirm,
} from "@/components/ui/responsive-dialog"
import { auth } from "@/lib/firebase"

const MAX_TAG_LENGTH = 30
const MAX_SUGGESTIONS = 8

export interface TaggableExpense {
  id: string
  vendor_name: string | null
  tags: string[] | null
}

interface ExpenseTagsDialogProps {
  expense: TaggableExpense | null
  /** Tags already used on other expenses, offered as one-tap suggestions. */
  knownTags: string[]
  onOpenChange: (open: boolean) => void
  /** Called after the tags are saved to the expense. Unused when `onApply` is set. */
  onSaved?: () => void
  /** Hands the chosen tags to the caller instead of saving them, for forms that save everything together. */
  onApply?: (tags: string[]) => void
}

async function saveExpenseTags(id: string, tags: string[]) {
  const user = auth.currentUser
  if (!user) throw new Error("Not authenticated")
  const token = await user.getIdToken()
  const response = await fetch("/api/receipts", {
    method: "PATCH",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ id, tags }),
  })
  if (!response.ok) throw new Error("Failed to save tags")
}

function hasTag(tags: string[], candidate: string) {
  return tags.some((tag) => tag.toLowerCase() === candidate.toLowerCase())
}

export function ExpenseTagsDialog({ expense, knownTags, onOpenChange, onSaved, onApply }: ExpenseTagsDialogProps) {
  return (
    <ResponsiveDialog open={expense !== null} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent>
        {expense && (
          <TagsForm
            key={expense.id}
            expense={expense}
            knownTags={knownTags}
            onDone={() => onOpenChange(false)}
            onSaved={onSaved}
            onApply={onApply}
          />
        )}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}

interface TagsFormProps {
  expense: TaggableExpense
  knownTags: string[]
  onDone: () => void
  onSaved?: () => void
  onApply?: (tags: string[]) => void
}

function TagsForm({ expense, knownTags, onDone, onSaved, onApply }: TagsFormProps) {
  const [draft, setDraft] = useState<string[]>(expense.tags ?? [])
  const [input, setInput] = useState("")
  const [saving, setSaving] = useState(false)

  const typed = input.trim().slice(0, MAX_TAG_LENGTH)
  const suggestions = knownTags
    .filter((tag, index, all) => all.findIndex((other) => other.toLowerCase() === tag.toLowerCase()) === index)
    .filter((tag) => !hasTag(draft, tag))
    .slice(0, MAX_SUGGESTIONS)

  function addTag(raw: string) {
    const tag = raw.trim().slice(0, MAX_TAG_LENGTH)
    if (tag && !hasTag(draft, tag)) setDraft((current) => [...current, tag])
    setInput("")
  }

  function removeTag(tag: string) {
    setDraft((current) => current.filter((existing) => existing !== tag))
  }

  async function handleSave() {
    if (saving) return
    const nextTags = typed && !hasTag(draft, typed) ? [...draft, typed] : draft
    if (onApply) {
      onApply(nextTags)
      onDone()
      return
    }
    setSaving(true)
    try {
      await saveExpenseTags(expense.id, nextTags)
      toast.success("Tags updated")
      onSaved?.()
      onDone()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to save tags")
      setSaving(false)
    }
  }

  return (
    <>
      <ResponsiveDialogHeader>
        <ResponsiveDialogTitle>Tags</ResponsiveDialogTitle>
        <ResponsiveDialogDescription srOnly>Add or remove tags on this expense.</ResponsiveDialogDescription>
      </ResponsiveDialogHeader>

      <ResponsiveDialogBody>
        <Input
          autoFocus
          aria-label="New tag"
          autoComplete="off"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing && event.keyCode !== 229) {
              event.preventDefault()
              addTag(input)
            }
          }}
          placeholder="Type a tag and press Enter"
          maxLength={MAX_TAG_LENGTH}
          disabled={saving}
        />

        {draft.length > 0 && (
          <ul className="flex flex-wrap gap-2" aria-label="Current tags">
            {draft.map((tag) => (
              <li
                key={tag}
                className="inline-flex items-center gap-1.5 rounded-full border bg-muted/40 py-1 pl-3 pr-2 text-sm font-medium text-foreground"
              >
                <span className="max-w-[12rem] truncate">{tag}</span>
                <button
                  type="button"
                  onClick={() => removeTag(tag)}
                  disabled={saving}
                  className="rounded-full p-0.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  aria-label={`Remove tag ${tag}`}
                >
                  <X className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}

        {suggestions.length > 0 && (
          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium text-muted-foreground">Suggestions</p>
            <div className="flex flex-wrap gap-2">
              {suggestions.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => addTag(tag)}
                  disabled={saving}
                  className="inline-flex items-center rounded-full border px-3 py-1 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="max-w-[12rem] truncate">{tag}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </ResponsiveDialogBody>

      <ResponsiveDialogFooter>
        <ResponsiveDialogConfirm label="Save tags" onClick={handleSave} loading={saving} />
      </ResponsiveDialogFooter>
    </>
  )
}
