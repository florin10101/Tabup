"use client"

import { useMemo, useState } from "react"
import { Check, Search } from "lucide-react"

import { Input } from "@/components/ui/input"
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogConfirm,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogSecondary,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog"
import { cn } from "@/lib/utils"
import {
  EMPTY_FILTERS,
  SORT_OPTIONS,
  UNGROUPED,
  countActiveFilters,
  type ActivityFilters,
  type ActivitySort,
  type FilterOption,
} from "@/lib/activity/filters"

interface GroupOption {
  id: string
  name: string
  color: string
}

interface ActivityFilterDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  value: ActivityFilters
  sortBy: ActivitySort
  onApply: (filters: ActivityFilters, sortBy: ActivitySort) => void
  groups: GroupOption[]
  vendorOptions: FilterOption[]
  tagOptions: FilterOption[]
  hasUngrouped: boolean
}

const VISIBLE_VENDORS = 5
const VISIBLE_TAGS = 10

/** Top options by default; a search matches across every option. Selected ones always stay visible. */
function pickVisible(options: FilterOption[], query: string, limit: number, selected: string[]): FilterOption[] {
  if (query) return options.filter((option) => option.label.toLowerCase().includes(query))
  const top = options.slice(0, limit)
  const missingSelected = options.filter((option) => selected.includes(option.value) && !top.includes(option))
  return [...top, ...missingSelected]
}

function SearchField({
  value,
  onChange,
  label,
  hint,
}: {
  value: string
  onChange: (value: string) => void
  label: string
  hint?: string
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="relative">
        <Search
          aria-hidden
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={label}
          aria-label={label}
          className="pl-9"
        />
      </div>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

function toggle(list: string[], item: string): string[] {
  return list.includes(item) ? list.filter((entry) => entry !== item) : [...list, item]
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</h3>
      {children}
    </section>
  )
}

function Chip({
  selected,
  onClick,
  children,
}: {
  selected: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        "flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors",
        selected
          ? "border-foreground bg-foreground text-background"
          : "border-border bg-background text-foreground hover:bg-muted",
      )}
    >
      {children}
    </button>
  )
}

export function ActivityFilterDialog(props: ActivityFilterDialogProps) {
  const { open, onOpenChange, value, sortBy, onApply, groups, vendorOptions, tagOptions, hasUngrouped } = props
  const [draft, setDraft] = useState<ActivityFilters>(value)
  const [draftSort, setDraftSort] = useState<ActivitySort>(sortBy)
  const [wasOpen, setWasOpen] = useState(open)
  const [vendorQuery, setVendorQuery] = useState("")
  const [tagQuery, setTagQuery] = useState("")

  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setDraft(value)
      setDraftSort(sortBy)
      setVendorQuery("")
      setTagQuery("")
    }
  }

  const trimmedQuery = vendorQuery.trim().toLowerCase()
  const trimmedTagQuery = tagQuery.trim().toLowerCase()
  const visibleVendors = useMemo(
    () => pickVisible(vendorOptions, trimmedQuery, VISIBLE_VENDORS, draft.vendors),
    [vendorOptions, trimmedQuery, draft.vendors],
  )
  const visibleTags = useMemo(
    () => pickVisible(tagOptions, trimmedTagQuery, VISIBLE_TAGS, draft.tags),
    [tagOptions, trimmedTagQuery, draft.tags],
  )

  const activeCount = countActiveFilters(draft)
  const hasGroups = groups.length > 0 || hasUngrouped
  const hasAnyOptions = hasGroups || tagOptions.length > 0 || vendorOptions.length > 0

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent height="tall">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Filter &amp; sort</ResponsiveDialogTitle>
          <ResponsiveDialogDescription srOnly>
            Choose how expenses are ordered, and narrow them and your total by vendor, group or tag.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        <ResponsiveDialogBody>
          <div className="flex flex-col gap-4">
            <Section title="Sort by">
              <div role="radiogroup" aria-label="Sort expenses by" className="flex flex-col rounded-lg border border-border p-1">
                {SORT_OPTIONS.map((option) => {
                  const selected = draftSort === option.value
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setDraftSort(option.value)}
                      className="flex min-h-12 w-full items-center gap-3 rounded-md px-2 text-left transition-colors hover:bg-muted"
                    >
                      <span
                        className={cn(
                          "flex size-5 shrink-0 items-center justify-center rounded-full border",
                          selected ? "border-foreground" : "border-border",
                        )}
                      >
                        {selected && <span className="size-2.5 rounded-full bg-foreground" />}
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="text-sm">{option.label}</span>
                        <span className="text-xs text-muted-foreground">{option.description}</span>
                      </span>
                    </button>
                  )
                })}
              </div>
            </Section>

            {!hasAnyOptions && (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Add some expenses and you will be able to filter them here.
              </p>
            )}

            {hasGroups && (
              <Section title="Group">
                <div className="flex flex-wrap gap-2">
                  {groups.map((group) => (
                    <Chip
                      key={group.id}
                      selected={draft.groups.includes(group.id)}
                      onClick={() => setDraft((current) => ({ ...current, groups: toggle(current.groups, group.id) }))}
                    >
                      <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: group.color }} />
                      {group.name}
                    </Chip>
                  ))}
                  {hasUngrouped && (
                    <Chip
                      selected={draft.groups.includes(UNGROUPED)}
                      onClick={() => setDraft((current) => ({ ...current, groups: toggle(current.groups, UNGROUPED) }))}
                    >
                      No group
                    </Chip>
                  )}
                </div>
              </Section>
            )}

            {tagOptions.length > 0 && (
              <Section title="Tags">
                <SearchField
                  value={tagQuery}
                  onChange={setTagQuery}
                  label="Search tags"
                  hint={!trimmedTagQuery && tagOptions.length > VISIBLE_TAGS ? `Top ${VISIBLE_TAGS} shown. Search for more.` : undefined}
                />
                {visibleTags.length === 0 ? (
                  <p className="py-2 text-sm text-muted-foreground">No tags found</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {visibleTags.map((tag) => (
                      <Chip
                        key={tag.value}
                        selected={draft.tags.includes(tag.value)}
                        onClick={() => setDraft((current) => ({ ...current, tags: toggle(current.tags, tag.value) }))}
                      >
                        {tag.label}
                      </Chip>
                    ))}
                  </div>
                )}
              </Section>
            )}

            {vendorOptions.length > 0 && (
              <Section title="Vendor">
                <SearchField
                  value={vendorQuery}
                  onChange={setVendorQuery}
                  label="Search vendors"
                  hint={!trimmedQuery && vendorOptions.length > VISIBLE_VENDORS ? `Top ${VISIBLE_VENDORS} shown. Search for more.` : undefined}
                />
                {visibleVendors.length === 0 ? (
                  <p className="py-2 text-sm text-muted-foreground">No vendors found</p>
                ) : (
                  <ul className="flex flex-col rounded-lg border border-border p-1">
                    {visibleVendors.map((vendor) => {
                      const selected = draft.vendors.includes(vendor.value)
                      return (
                        <li key={vendor.value}>
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={selected}
                            onClick={() => setDraft((current) => ({ ...current, vendors: toggle(current.vendors, vendor.value) }))}
                            className="flex min-h-10 w-full items-center gap-3 rounded-md px-2 text-left text-sm transition-colors hover:bg-muted"
                          >
                            <span
                              className={cn(
                                "flex size-5 shrink-0 items-center justify-center rounded border",
                                selected ? "border-foreground bg-foreground text-background" : "border-border",
                              )}
                            >
                              {selected && <Check className="size-3.5" />}
                            </span>
                            <span className="min-w-0 flex-1 truncate">{vendor.label}</span>
                            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{vendor.count}</span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </Section>
            )}
          </div>
        </ResponsiveDialogBody>

        <ResponsiveDialogFooter>
          <ResponsiveDialogSecondary
            label="Clear"
            symbol="arrow.counterclockwise"
            disabled={activeCount === 0}
            onClick={() => setDraft(EMPTY_FILTERS)}
          />
          <ResponsiveDialogConfirm
            label="Apply"
            onClick={() => {
              onApply(draft, draftSort)
              onOpenChange(false)
            }}
          />
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
