"use client"

import { Plus } from "lucide-react"
import { TableCell } from "@/components/ui/table"

const VISIBLE_TAGS_MOBILE = 1
const VISIBLE_TAGS_DESKTOP = 2

const chipClass = "inline-flex h-6 items-center rounded-full border bg-muted/40 px-2.5 text-xs font-medium"

interface ExpenseTagsCellProps {
  tags: string[]
  /** Used for the accessible name, e.g. the vendor. */
  label: string
  onEdit: () => void
}

export function ExpenseTagsCell({ tags, label, onEdit }: ExpenseTagsCellProps) {
  const mobileOverflow = tags.slice(VISIBLE_TAGS_MOBILE)
  const desktopOverflow = tags.slice(VISIBLE_TAGS_DESKTOP)

  return (
    <TableCell
      className="cursor-pointer"
      onClick={(event) => {
        event.stopPropagation()
        onEdit()
      }}
    >
      <button
        type="button"
        aria-label={`Manage tags for ${label}`}
        className="flex w-full min-w-[8rem] flex-nowrap items-center gap-1.5 overflow-hidden rounded-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:max-w-[9rem] md:flex-wrap"
      >
        {tags.slice(0, VISIBLE_TAGS_DESKTOP).map((tag, index) => (
          <span
            key={tag}
            className={`${chipClass} min-w-0 max-w-[7rem] shrink text-foreground ${index >= VISIBLE_TAGS_MOBILE ? "max-md:hidden" : ""}`}
          >
            <span className="truncate">{tag}</span>
          </span>
        ))}
        {mobileOverflow.length > 0 && (
          <span className={`${chipClass} shrink-0 text-muted-foreground md:hidden`} title={mobileOverflow.join(", ")}>
            +{mobileOverflow.length}
          </span>
        )}
        {desktopOverflow.length > 0 && (
          <span className={`${chipClass} shrink-0 text-muted-foreground max-md:hidden`} title={desktopOverflow.join(", ")}>
            +{desktopOverflow.length}
          </span>
        )}
        <span
          aria-hidden="true"
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-dashed bg-muted/40 text-muted-foreground transition-colors hover:border-solid hover:bg-muted hover:text-foreground"
        >
          <Plus className="size-3" strokeWidth={2.5} />
        </span>
      </button>
    </TableCell>
  )
}
