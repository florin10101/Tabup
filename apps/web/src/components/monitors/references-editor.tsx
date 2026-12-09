"use client"

import { useState } from "react"
import { Pencil, Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogConfirm,
  ResponsiveDialogContent,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog"
import { AddressAutocomplete } from "@/components/address-autocomplete"
import { REFERENCE_KIND_META } from "@/components/monitors/signal-references"
import { useMediaQuery } from "@/hooks/use-media-query"
import { formatPhoneInput, validateReferenceValue } from "@/lib/monitors/reference-validation"
import { cn } from "@/lib/utils"
import type { SignalReference, SignalReferenceKind } from "@/lib/monitors/types"

const KINDS = Object.keys(REFERENCE_KIND_META) as SignalReferenceKind[]

type Draft = {
  id: string | null
  kind: SignalReferenceKind
  value: string
  label: string
  /** The address text last picked from the search suggestions; only that exact text is accepted. */
  verifiedAddress: string | null
}

const EMPTY_DRAFT: Draft = { id: null, kind: "url", value: "", label: "", verifiedAddress: null }

function inputProps(kind: SignalReferenceKind) {
  switch (kind) {
    case "email":
      return { type: "email", inputMode: "email" as const, autoCapitalize: "none", autoComplete: "off" }
    case "phone":
      return { type: "tel", inputMode: "tel" as const, autoComplete: "off" }
    case "url":
      return { type: "text", inputMode: "url" as const, autoCapitalize: "none", autoComplete: "off" }
    default:
      return { type: "text" }
  }
}

function getValueError(draft: Draft): string | null {
  if (draft.kind === "address") {
    if (!draft.value.trim()) return "This field is required."
    return draft.value === draft.verifiedAddress ? null : "Choose an address from the search suggestions."
  }
  return validateReferenceValue(draft.kind, draft.value).error
}

export function ReferencesEditor({
  references,
  onChange,
  disabled,
}: {
  references: SignalReference[]
  onChange: (references: SignalReference[]) => void
  disabled?: boolean
}) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [showErrors, setShowErrors] = useState(false)
  const isDesktop = useMediaQuery("(min-width: 768px)")

  const openDraft = (next: Draft | null) => {
    setShowErrors(false)
    setDraft(next)
  }

  const valueError = draft ? getValueError(draft) : null

  const save = () => {
    if (!draft) return
    if (valueError) {
      setShowErrors(true)
      return
    }
    const value = draft.kind === "address" ? draft.value.trim() : validateReferenceValue(draft.kind, draft.value).value
    const label = draft.label.trim()
    const next: SignalReference = {
      id: draft.id ?? crypto.randomUUID(),
      kind: draft.kind,
      value,
      ...(label ? { label } : {}),
    }
    onChange(
      draft.id
        ? references.map((reference) => (reference.id === draft.id ? next : reference))
        : [...references, next],
    )
    openDraft(null)
  }

  const remove = () => {
    if (!draft?.id) return
    onChange(references.filter((reference) => reference.id !== draft.id))
    openDraft(null)
  }

  const isEditing = Boolean(draft?.id)

  return (
    <section aria-label="Reference info" className="mt-6 flex flex-col gap-2">
      <div>
        <h3 className="text-sm font-medium">Reference info</h3>
        <p className="text-xs text-muted-foreground">Websites, phone numbers, or addresses that help you act on this.</p>
      </div>

      <div className="overflow-hidden rounded-lg border">
        {references.map((reference) => {
          const meta = REFERENCE_KIND_META[reference.kind]
          const Icon = meta.icon
          const label = reference.label?.trim()
          return (
            <button
              key={reference.id}
              type="button"
              disabled={disabled}
              onClick={() =>
                openDraft({
                  id: reference.id,
                  kind: reference.kind,
                  value: reference.value,
                  label: reference.label ?? "",
                  verifiedAddress: reference.kind === "address" ? reference.value : null,
                })
              }
              className="flex w-full items-center justify-between gap-3 border-b px-3 py-2.5 text-left transition-colors hover:bg-muted/50 disabled:opacity-50"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Icon className="size-4 shrink-0 text-muted-foreground" />
                <span className="truncate text-sm">{reference.value}</span>
                {label && (
                  <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">{label}</span>
                )}
              </span>
              <Pencil className="size-4 shrink-0 text-muted-foreground" />
            </button>
          )
        })}
        <button
          type="button"
          disabled={disabled}
          onClick={() => openDraft(EMPTY_DRAFT)}
          className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-muted-foreground transition-colors hover:bg-muted/50 disabled:opacity-50"
        >
          <Plus className="size-4" />
          <span className="text-sm">Add reference</span>
        </button>
      </div>

      <ResponsiveDialog open={draft !== null} onOpenChange={(open) => !open && openDraft(null)}>
        <ResponsiveDialogContent>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>{isEditing ? "Edit reference" : "Add reference"}</ResponsiveDialogTitle>
          </ResponsiveDialogHeader>
          {draft && (
            <>
            <ResponsiveDialogBody>
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Reference type">
                {KINDS.map((kind) => {
                  const { icon: Icon, label } = REFERENCE_KIND_META[kind]
                  const selected = draft.kind === kind
                  return (
                    <button
                      key={kind}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => {
                        if (kind === draft.kind) return
                        setShowErrors(false)
                        setDraft({ ...draft, kind, value: "", verifiedAddress: null })
                      }}
                      className={cn(
                        "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors",
                        selected ? "border-foreground bg-foreground text-background" : "text-muted-foreground hover:bg-muted/50",
                      )}
                    >
                      <Icon className="size-3.5" />
                      {label}
                    </button>
                  )
                })}
              </div>
              <div className="space-y-1.5">
                {draft.kind === "address" ? (
                  <AddressAutocomplete
                    key="address"
                    value={draft.value}
                    onChange={(value) => setDraft((current) => (current ? { ...current, value } : current))}
                    onSelect={(value) =>
                      setDraft((current) => (current ? { ...current, value, verifiedAddress: value } : current))
                    }
                    placeholder="Start typing an address..."
                    dropdownPosition={isDesktop ? "below" : "above"}
                  />
                ) : (
                  <Input
                    key={draft.kind}
                    {...inputProps(draft.kind)}
                    value={draft.value}
                    onChange={(event) => {
                      const value = draft.kind === "phone" ? formatPhoneInput(event.target.value) : event.target.value
                      setDraft({ ...draft, value })
                    }}
                    onBlur={() => draft.value.trim() && setShowErrors(true)}
                    placeholder={REFERENCE_KIND_META[draft.kind].placeholder}
                    aria-label="Reference value"
                    aria-invalid={showErrors && Boolean(valueError)}
                    aria-describedby={showErrors && valueError ? "reference-value-error" : undefined}
                    autoFocus
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) save()
                    }}
                  />
                )}
                {showErrors && valueError && (
                  <p id="reference-value-error" role="alert" className="text-xs text-destructive">
                    {valueError}
                  </p>
                )}
              </div>
              <Input
                value={draft.label}
                onChange={(event) => setDraft({ ...draft, label: event.target.value })}
                placeholder="Label (optional)"
                aria-label="Reference label"
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) save()
                }}
              />
            </ResponsiveDialogBody>
            <ResponsiveDialogFooter>
              {isEditing && (
                <Button type="button" variant="trash" size="icon" onClick={remove} aria-label="Delete reference">
                  <Trash2 className="size-4" />
                </Button>
              )}
              <ResponsiveDialogConfirm label="Save reference" onClick={save} disabled={!draft.value.trim()} />
            </ResponsiveDialogFooter>
            </>
          )}
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </section>
  )
}
