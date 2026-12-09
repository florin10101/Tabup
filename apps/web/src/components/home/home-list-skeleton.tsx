import { Skeleton } from "@/components/ui/skeleton"
import { RECEIPT_CARD_CLASSES } from "@/components/receipt-card-content"
import { cn } from "@/lib/utils"

const ACTIVITY_ROW_WIDTHS = [
  { title: "w-36", subtitle: "w-24" },
  { title: "w-28", subtitle: "w-20" },
  { title: "w-40", subtitle: "w-28" },
  { title: "w-32", subtitle: "w-16" },
  { title: "w-44", subtitle: "w-24" },
  { title: "w-28", subtitle: "w-20" },
] as const

const SIGNAL_ROW_WIDTHS = [
  { title: "w-32", amount: "w-12", detail: "w-16" },
  { title: "w-40", amount: "w-10", detail: "w-20" },
  { title: "w-28", amount: "w-14", detail: "w-16" },
  { title: "w-36", amount: "w-12", detail: "w-14" },
  { title: "w-44", amount: "w-10", detail: "w-20" },
  { title: "w-32", amount: "w-12", detail: "w-16" },
] as const

/** Placeholder list matching Activity receipt rows while expenses load. */
export function ActivityListSkeleton({
  count = ACTIVITY_ROW_WIDTHS.length,
  className,
}: {
  count?: number
  className?: string
}) {
  return (
    <div
      className={cn("flex flex-col gap-3", className)}
      role="status"
      aria-label="Loading expenses"
      aria-busy="true"
    >
      {Array.from({ length: count }, (_, index) => {
        const widths = ACTIVITY_ROW_WIDTHS[index % ACTIVITY_ROW_WIDTHS.length]
        return (
          <div key={index} className={RECEIPT_CARD_CLASSES} aria-hidden="true">
            <Skeleton className="size-12 shrink-0 rounded-full" />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Skeleton className={cn("h-4 max-w-full", widths.title)} />
              <Skeleton className={cn("h-3 max-w-full", widths.subtitle)} />
            </div>
            <Skeleton className="h-4 w-14 shrink-0 rounded-md" />
          </div>
        )
      })}
    </div>
  )
}

/** Placeholder list matching Signals monitor rows while monitors load. */
export function SignalsListSkeleton({
  count = SIGNAL_ROW_WIDTHS.length,
  className,
}: {
  count?: number
  className?: string
}) {
  return (
    <div
      className={cn("flex flex-col gap-3", className)}
      role="status"
      aria-label="Loading signals"
      aria-busy="true"
    >
      {Array.from({ length: count }, (_, index) => {
        const widths = SIGNAL_ROW_WIDTHS[index % SIGNAL_ROW_WIDTHS.length]
        return (
          <div
            key={index}
            className="flex flex-col gap-2 rounded-xl border bg-card p-3.5"
            aria-hidden="true"
          >
            <div className="flex items-center gap-3">
              <Skeleton className="size-9 shrink-0 rounded-full" />
              <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
                <Skeleton className={cn("h-4 max-w-full", widths.title)} />
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <Skeleton className={cn("h-4", widths.amount)} />
                  <Skeleton className={cn("h-3", widths.detail)} />
                </div>
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}
