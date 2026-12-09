import type { SignalReference, SignalReferenceKind } from "@/lib/monitors/types"

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const HOSTNAME_PATTERN = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i
const NOTE_MAX_LENGTH = 500

/** Formats as the user types: (555) 123-4567. Accepts a leading +1 or 1. */
export function formatPhoneInput(raw: string): string {
  let digits = raw.replace(/\D/g, "")
  if (digits.length > 10 && digits.startsWith("1")) digits = digits.slice(1)
  digits = digits.slice(0, 10)
  if (digits.length === 0) return ""
  if (digits.length <= 3) return `(${digits}`
  if (digits.length <= 6) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`
}

function normalizeUrl(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed || /\s/.test(trimmed)) return null
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
  try {
    const url = new URL(hasScheme ? trimmed : `https://${trimmed}`)
    if (url.protocol !== "https:" && url.protocol !== "http:") return null
    if (!HOSTNAME_PATTERN.test(url.hostname)) return null
    return url.toString().replace(/\/$/, "")
  } catch {
    return null
  }
}

export type ReferenceValidation = { value: string; error: null } | { value: string; error: string }

/**
 * Validates and normalizes a reference value for its kind. Addresses are validated
 * separately because they must be chosen from the address search suggestions.
 */
export function validateReferenceValue(kind: SignalReferenceKind, raw: string): ReferenceValidation {
  const value = raw.trim()
  if (!value) return { value, error: "This field is required." }

  switch (kind) {
    case "email":
      return EMAIL_PATTERN.test(value)
        ? { value: value.toLowerCase(), error: null }
        : { value, error: "Enter a valid email like name@example.com." }
    case "phone": {
      const digits = value.replace(/\D/g, "")
      const national = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits
      if (national.length !== 10 || /^[01]/.test(national)) {
        return { value, error: "Enter a valid 10-digit phone number." }
      }
      return { value: formatPhoneInput(national), error: null }
    }
    case "url": {
      const normalized = normalizeUrl(value)
      return normalized
        ? { value: normalized, error: null }
        : { value, error: "Enter a valid website like example.com/returns." }
    }
    case "address":
      return { value, error: null }
    case "note":
      return value.length > NOTE_MAX_LENGTH
        ? { value, error: `Keep notes under ${NOTE_MAX_LENGTH} characters.` }
        : { value, error: null }
  }
}

export interface ReferenceInput {
  kind: SignalReferenceKind
  value: string
  label?: string | null
}

/**
 * Turns references supplied by the assistant into saved-shape references. Values
 * are validated and normalized exactly like the manual editor; any that fail are
 * returned in `rejected` so the assistant can tell the user instead of silently
 * dropping them.
 */
export function buildReferences(inputs: ReferenceInput[]): {
  references: SignalReference[]
  rejected: { value: string; reason: string }[]
} {
  const references: SignalReference[] = []
  const rejected: { value: string; reason: string }[] = []

  for (const input of inputs) {
    const result = validateReferenceValue(input.kind, input.value)
    if (result.error) {
      rejected.push({ value: input.value, reason: result.error })
      continue
    }
    const label = input.label?.trim()
    references.push({
      id: crypto.randomUUID(),
      kind: input.kind,
      value: result.value,
      ...(label ? { label } : {}),
    })
  }

  return { references, rejected }
}
