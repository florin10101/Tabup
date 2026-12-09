"use client"

import { useState, type ComponentType, type ReactNode } from "react"
import useSWR from "swr"
import {
  Check,
  Copy,
  ExternalLink,
  Globe,
  Hash,
  ListChecks,
  Mail,
  MapPin,
  Navigation,
  Phone,
  Send,
  Undo2,
} from "lucide-react"
import type { ReturnInfo } from "@/lib/receipt-schema"
import { fetchExpense } from "@/components/monitors/expense-summary"

interface ReturnInstructionsProps {
  receiptId: string
}

type IconType = ComponentType<{ className?: string }>

const METHOD_LABEL: Record<ReturnInfo["methods"][number], string> = {
  in_store: "In store",
  mail: "By mail",
  online: "Online",
  phone: "By phone",
  pickup: "Carrier pickup",
  exchange_only: "Exchange only",
}

export const ACTION_CLASS =
  "inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-border text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"

export function safeWebUrl(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`
  try {
    const url = new URL(candidate)
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null
  } catch {
    return null
  }
}

export function displayUrl(raw: string): string {
  return raw.trim().replace(/^https?:\/\//i, "").replace(/\/$/, "")
}

export function phoneHref(raw: string): string | null {
  const digits = raw.replace(/[^\d+]/g, "")
  return digits.replace(/\D/g, "").length >= 7 ? `tel:${digits}` : null
}

export function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      setCopied(false)
    }
  }

  return (
    <button
      type="button"
      onClick={copy}
      className={ACTION_CLASS}
      aria-label={copied ? `Copied ${label}` : `Copy ${label}`}
      title={copied ? "Copied" : `Copy ${label}`}
    >
      {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
    </button>
  )
}

interface InfoRowProps {
  icon: IconType
  title: string
  value: string
  actions: ReactNode
}

export function InfoRow({ icon: Icon, title, value, actions }: InfoRowProps) {
  return (
    <li className="flex items-start gap-3 p-4">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
        <Icon className="size-4" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-xs text-muted-foreground">{title}</span>
        <span className="break-words text-sm font-medium text-foreground">{value}</span>
      </div>
      <div className="flex shrink-0 items-center gap-1.5 self-center">{actions}</div>
    </li>
  )
}

function hasContent(info: ReturnInfo | null | undefined): info is ReturnInfo {
  if (!info) return false
  return Boolean(
    info.address ||
      info.url ||
      info.phone ||
      info.email ||
      info.orderNumber ||
      info.refundMethod ||
      info.restockingFee ||
      info.requirements?.length ||
      info.methods?.length,
  )
}

export function ReturnInstructions({ receiptId }: ReturnInstructionsProps) {
  const { data: expense } = useSWR(["expense-summary", receiptId], fetchExpense)
  const info = expense?.return_info

  if (!hasContent(info)) return null

  const webUrl = info.url ? safeWebUrl(info.url) : null
  const callHref = info.phone ? phoneHref(info.phone) : null
  const details = [
    info.refundMethod ? { label: "Refund", value: info.refundMethod } : null,
    info.restockingFee ? { label: "Fees", value: info.restockingFee } : null,
  ].filter((entry): entry is { label: string; value: string } => entry !== null)
  const requirements = info.requirements ?? []
  const methods = info.methods ?? []

  return (
    <section aria-label="Vendor details" className="flex flex-col gap-2">
      <h2 className="px-1 text-xs font-medium text-muted-foreground">Vendor details</h2>
      <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        {methods.length > 0 && (
          <li className="flex items-start gap-3 p-4">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
              <Undo2 className="size-4" />
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <span className="text-xs text-muted-foreground">Return method</span>
              <ul className="flex flex-wrap gap-1.5">
                {methods.map((method) => (
                  <li
                    key={method}
                    className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-foreground"
                  >
                    {METHOD_LABEL[method]}
                  </li>
                ))}
              </ul>
            </div>
          </li>
        )}

        {info.address && (
          <InfoRow
            icon={MapPin}
            title="Vendor address"
            value={info.address}
            actions={
              <>
                <CopyButton value={info.address} label="vendor address" />
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(info.address)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={ACTION_CLASS}
                  aria-label="Open address in maps"
                  title="Open in maps"
                >
                  <Navigation className="size-4" />
                </a>
              </>
            }
          />
        )}

        {info.url && (
          <InfoRow
            icon={Globe}
            title="Vendor website"
            value={displayUrl(info.url)}
            actions={
              webUrl ? (
                <a
                  href={webUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={ACTION_CLASS}
                  aria-label="Open vendor website"
                  title="Open website"
                >
                  <ExternalLink className="size-4" />
                </a>
              ) : (
                <CopyButton value={info.url} label="vendor website" />
              )
            }
          />
        )}

        {info.phone && (
          <InfoRow
            icon={Phone}
            title="Vendor phone"
            value={info.phone}
            actions={
              callHref ? (
                <a href={callHref} className={ACTION_CLASS} aria-label="Call vendor" title="Call">
                  <Phone className="size-4" />
                </a>
              ) : (
                <CopyButton value={info.phone} label="vendor phone" />
              )
            }
          />
        )}

        {info.email && (
          <InfoRow
            icon={Mail}
            title="Vendor email"
            value={info.email}
            actions={
              <a
                href={`mailto:${info.email}`}
                className={ACTION_CLASS}
                aria-label="Email vendor"
                title="Email"
              >
                <Send className="size-4" />
              </a>
            }
          />
        )}

        {info.orderNumber && (
          <InfoRow
            icon={Hash}
            title="Order number"
            value={info.orderNumber}
            actions={<CopyButton value={info.orderNumber} label="order number" />}
          />
        )}

        {(requirements.length > 0 || details.length > 0) && (
          <li className="flex items-start gap-3 p-4">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
              <ListChecks className="size-4" />
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <span className="text-xs text-muted-foreground">Before you return</span>
              {requirements.length > 0 && (
                <ul className="flex flex-col gap-1">
                  {requirements.map((requirement) => (
                    <li key={requirement} className="text-sm text-foreground">
                      {requirement}
                    </li>
                  ))}
                </ul>
              )}
              {details.length > 0 && (
                <dl className="flex flex-col gap-1">
                  {details.map((detail) => (
                    <div key={detail.label} className="flex gap-2 text-sm">
                      <dt className="text-muted-foreground">{detail.label}</dt>
                      <dd className="text-foreground">{detail.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          </li>
        )}
      </ul>
    </section>
  )
}
