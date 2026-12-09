import { useState, type ReactNode } from "react"
import { HoverActionOverlay } from "@/components/ui/hover-action-overlay"
import { Car, FileText, Mail, MessageSquare, PenLine, Receipt as ReceiptIcon } from "lucide-react"

/** How the leading thumbnail should be rendered. */
export type ReceiptThumbnailKind = "image" | "pdf" | "manual" | "mileage" | "email" | "sms" | "none"

/**
 * Decides which thumbnail treatment a receipt gets from its stored file path,
 * tags, and source. Shared so the activity list and the AI assistant agree.
 */
export function receiptThumbnailKind(
  pathname: string | null | undefined,
  tags: string[] | null | undefined,
  options?: { source?: string | null; hasEmailHtml?: boolean },
): ReceiptThumbnailKind {
  if (tags?.includes("Mileage Entry") || options?.source === "mileage") return "mileage"
  if (pathname?.startsWith("mileage/")) return "mileage"
  if (
    pathname?.startsWith("email-receipts/") ||
    (options?.source === "email-entry" && (!pathname || options?.hasEmailHtml))
  ) {
    return "email"
  }
  const isSmsSource = ["sms-upload", "mobile-upload", "mobile-entry"].includes(options?.source || "")
  if (pathname?.startsWith("sms/") || (isSmsSource && !pathname)) return "sms"
  if (!pathname) return options?.source === "manual" ? "manual" : "none"
  if (pathname.startsWith("manual/")) return "manual"
  if (pathname.toLowerCase().endsWith(".pdf")) return "pdf"
  return "image"
}

export function ReceiptThumbnail({
  kind,
  imageUrl,
  previewUrl,
}: {
  kind: ReceiptThumbnailKind
  imageUrl?: string | null
  /** JPEG the browser can load with no Authorization header. */
  previewUrl?: string | null
}) {
  const [failedPreview, setFailedPreview] = useState<string | null>(null)
  const showPreview = Boolean(previewUrl) && failedPreview !== previewUrl && (kind === "image" || kind === "pdf")
  const photoSrc = showPreview ? previewUrl : kind === "image" ? imageUrl : null
  const hasPhoto = Boolean(photoSrc)
  return (
    <div
      className={`flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted ${
        hasPhoto ? "border" : ""
      }`}
    >
      {kind === "mileage" ? (
        <Car className="size-5 text-muted-foreground" />
      ) : kind === "email" ? (
        <Mail className="size-5 text-muted-foreground" />
      ) : kind === "sms" ? (
        <MessageSquare className="size-5 text-muted-foreground" />
      ) : kind === "manual" ? (
        <PenLine className="size-5 text-muted-foreground" />
      ) : hasPhoto ? (
        <img
          src={photoSrc || "/placeholder.svg"}
          alt="Expense"
          className="size-full object-cover object-top"
          onError={() => {
            if (showPreview && previewUrl) setFailedPreview(previewUrl)
          }}
        />
      ) : kind === "pdf" ? (
        <FileText className="size-5 text-muted-foreground" />
      ) : (
        <ReceiptIcon className="size-5 text-muted-foreground" />
      )}
    </div>
  )
}

/** A group chip matching the activity list's styling. */
export function ReceiptGroupChip({
  name,
  color,
  className = "",
}: {
  name: string | null
  color?: string | null
  className?: string
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium text-muted-foreground whitespace-nowrap ${className}`}
    >
      {name ? (
        <>
          <span
            className="size-2 shrink-0 rounded-full"
            style={color ? { backgroundColor: color } : undefined}
          />
          {name}
        </>
      ) : (
        <span className="text-muted-foreground/60">No group</span>
      )}
    </span>
  )
}

/**
 * The inner layout of a receipt row: thumbnail, vendor/date, optional actions,
 * and amount. The clickable wrapper stays with the caller so the activity list
 * can keep its swipe container while the assistant can use a Link.
 */
export function ReceiptCardContent({
  thumbnailKind,
  imageUrl,
  previewUrl,
  title,
  titleClassName = "",
  dateLabel,
  detailLabel,
  amountLabel,
  actions,
  trailing,
}: {
  thumbnailKind: ReceiptThumbnailKind
  imageUrl?: string | null
  previewUrl?: string | null
  title: ReactNode
  titleClassName?: string
  dateLabel: string
  /** Optional third line, e.g. a few line items from the receipt. */
  detailLabel?: string | null
  amountLabel: string
  /** Controls rendered between the text and the amount. */
  actions?: ReactNode
  /** Rendered after the amount, e.g. a delete button. */
  trailing?: ReactNode
}) {
  return (
    <>
      <ReceiptThumbnail kind={thumbnailKind} imageUrl={imageUrl} previewUrl={previewUrl} />

      <div className="min-w-0 flex-1">
        <p className={`truncate font-medium ${titleClassName}`}>{title}</p>
        <p className="truncate text-sm text-muted-foreground">{dateLabel}</p>
        {detailLabel && <p className="truncate text-xs text-muted-foreground/80">{detailLabel}</p>}
      </div>

      <div className="flex items-center gap-3">
        {actions}
        <div className="font-semibold whitespace-nowrap">{amountLabel}</div>
      </div>

      {/* Trailing action (e.g. delete) - hidden on mobile, overlaid over the
          amount on hover on desktop so the row stays full width at rest
          instead of reserving space for it. A fading scrim behind it keeps
          the layout legible underneath. */}
      {trailing && (
        <HoverActionOverlay className="w-24">{trailing}</HoverActionOverlay>
      )}
    </>
  )
}

/** Shared classes for the clickable receipt row container. */
export const RECEIPT_CARD_CLASSES = "group relative flex items-center gap-3 rounded-2xl border bg-card p-3"
