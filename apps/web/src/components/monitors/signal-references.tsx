"use client"

import type { ComponentType } from "react"
import { ExternalLink, Globe, Mail, MapPin, Navigation, Phone, Send, StickyNote } from "lucide-react"
import type { SignalReference, SignalReferenceKind } from "@/lib/monitors/types"
import {
  ACTION_CLASS,
  CopyButton,
  InfoRow,
  displayUrl,
  phoneHref,
  safeWebUrl,
} from "@/components/monitors/return-instructions"

type IconType = ComponentType<{ className?: string }>

export const REFERENCE_KIND_META: Record<SignalReferenceKind, { label: string; icon: IconType; placeholder: string }> = {
  url: { label: "Website", icon: Globe, placeholder: "example.com/returns" },
  phone: { label: "Phone", icon: Phone, placeholder: "(555) 123-4567" },
  address: { label: "Address", icon: MapPin, placeholder: "123 Main St, City, ST 12345" },
  email: { label: "Email", icon: Mail, placeholder: "support@example.com" },
  note: { label: "Note", icon: StickyNote, placeholder: "Anything worth remembering" },
}

function ReferenceRow({ reference }: { reference: SignalReference }) {
  const meta = REFERENCE_KIND_META[reference.kind]
  const title = reference.label?.trim() || meta.label
  const value = reference.value

  switch (reference.kind) {
    case "url": {
      const href = safeWebUrl(value)
      return (
        <InfoRow
          icon={meta.icon}
          title={title}
          value={displayUrl(value)}
          actions={
            href ? (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className={ACTION_CLASS}
                aria-label={`Open ${title}`}
                title="Open link"
              >
                <ExternalLink className="size-4" />
              </a>
            ) : (
              <CopyButton value={value} label={title} />
            )
          }
        />
      )
    }
    case "phone": {
      const href = phoneHref(value)
      return (
        <InfoRow
          icon={meta.icon}
          title={title}
          value={value}
          actions={
            href ? (
              <a href={href} className={ACTION_CLASS} aria-label={`Call ${title}`} title="Call">
                <Phone className="size-4" />
              </a>
            ) : (
              <CopyButton value={value} label={title} />
            )
          }
        />
      )
    }
    case "address":
      return (
        <InfoRow
          icon={meta.icon}
          title={title}
          value={value}
          actions={
            <>
              <CopyButton value={value} label={title} />
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(value)}`}
                target="_blank"
                rel="noopener noreferrer"
                className={ACTION_CLASS}
                aria-label={`Open ${title} in maps`}
                title="Open in maps"
              >
                <Navigation className="size-4" />
              </a>
            </>
          }
        />
      )
    case "email":
      return (
        <InfoRow
          icon={meta.icon}
          title={title}
          value={value}
          actions={
            <a href={`mailto:${value}`} className={ACTION_CLASS} aria-label={`Email ${title}`} title="Email">
              <Send className="size-4" />
            </a>
          }
        />
      )
    default:
      return (
        <InfoRow
          icon={meta.icon}
          title={title}
          value={value}
          actions={<CopyButton value={value} label={title} />}
        />
      )
  }
}

export function SignalReferences({ references }: { references?: SignalReference[] }) {
  const items = (references ?? []).filter((reference) => reference.value.trim())
  if (items.length === 0) return null

  return (
    <section aria-label="Reference info" className="flex flex-col gap-2">
      <h2 className="px-1 text-xs font-medium text-muted-foreground">Reference info</h2>
      <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        {items.map((reference) => (
          <ReferenceRow key={reference.id} reference={reference} />
        ))}
      </ul>
    </section>
  )
}
