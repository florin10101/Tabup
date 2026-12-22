import { useEffect, useRef, type CSSProperties } from "react"
import { Loader2, Search, Sparkles, X } from "lucide-react"
import { NativeSlot } from "@/components/native/native-slot"

/**
 * Floating search input, centered along the bottom edge - paired with the
 * assistant/add/camera launcher FABs (opened via the search icon there).
 * Slides up from the bottom, mirroring the mobile launcher pill's position
 * so search reads as another mode of the same bottom toolbar.
 */
export function FloatingSearchBar({
  open,
  query,
  onQueryChange,
  onClose,
  onAskAi,
  onDeepSearch,
  deepSearchActive,
  isSearching,
  placeholder = "Search...",
  footerInset = 0,
}: {
  open: boolean
  query: string
  onQueryChange: (value: string) => void
  onClose: () => void
  /** Hands the current query off to the assistant chat and closes search.
   * Omit to hide the "Ask AI" affordance entirely. */
  onAskAi?: (query: string) => void
  /** Runs AI Deep Search for the current query. When provided, it replaces
   * the "Ask AI" button inside the search field. */
  onDeepSearch?: () => void
  /** True once deep search results are applied to the current query. */
  deepSearchActive?: boolean
  isSearching?: boolean
  placeholder?: string
  footerInset?: number
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (open) {
      // Wait for the slide-up transition to start before focusing so mobile
      // keyboards don't fight the animation.
      const timeout = setTimeout(() => inputRef.current?.focus(), 50)
      return () => clearTimeout(timeout)
    }
  }, [open])

  const suppressNextClickRef = useRef(false)
  const hasQueryRef = useRef(false)
  hasQueryRef.current = query.trim().length > 0

  // Empty-query outside taps only dismiss search. The matching click is
  // swallowed so it never also activates whatever sat underneath.
  useEffect(() => {
    const handleClickCapture = (e: MouseEvent) => {
      if (suppressNextClickRef.current) {
        suppressNextClickRef.current = false
        e.preventDefault()
        e.stopPropagation()
      }
    }
    document.addEventListener("click", handleClickCapture, true)
    return () => document.removeEventListener("click", handleClickCapture, true)
  }, [])

  useEffect(() => {
    if (!open) return
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node
      // Once something is typed, outside taps behave like normal clicks so a
      // search result can be opened. Closing here would clear the query and
      // reshuffle the list before the click lands.
      if (hasQueryRef.current) return
      if (containerRef.current && !containerRef.current.contains(target)) {
        suppressNextClickRef.current = true
        e.preventDefault()
        onClose()
      }
    }
    document.addEventListener("pointerdown", handlePointerDown, true)
    return () => document.removeEventListener("pointerdown", handlePointerDown, true)
  }, [open, onClose])

  const bottomOffset = `calc(1rem + ${footerInset}px + var(--safe-bottom))`

  return (
    <div
      data-floating-search-bar
      className="fixed inset-x-0 bottom-0 z-50 flex justify-center px-4 pb-(--bottom-offset) transition-[padding-bottom] duration-200 ease-in-out md:pb-[calc(var(--bottom-offset)+0.25rem)]"
      style={{ "--bottom-offset": bottomOffset, pointerEvents: open ? "auto" : "none" } as CSSProperties}
      aria-hidden={!open}
    >
      <div
        ref={containerRef}
        className="flex w-full max-w-lg items-center gap-2 transition-all duration-200 ease-in-out"
        style={{
          transform: open ? "translateY(0) scale(1)" : "translateY(0.75rem) scale(0.98)",
          opacity: open ? 1 : 0,
          pointerEvents: open ? "auto" : "none",
        }}
      >
        <NativeSlot
          id="search.input"
          group="search.bar"
          order={0}
          kind="input"
          label="Search"
          symbol="magnifyingglass"
          placeholder={placeholder}
          value={query}
          enabled={open}
          onPress={() => {}}
          onInput={onQueryChange}
        >
        <div className="flex h-[52px] min-w-0 flex-1 items-center gap-3 rounded-full border border-border bg-background pl-5 pr-1.5 transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 md:h-11 md:pl-4 md:pr-1.5">
          <Search className="size-5 shrink-0 text-muted-foreground md:size-4" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose()
            }}
            placeholder={placeholder}
            className="min-w-0 flex-1 bg-transparent text-base text-foreground placeholder:text-muted-foreground focus:outline-none md:text-sm"
          />
          {query.trim() && onDeepSearch ? (
            <NativeSlot
              id="search.deep"
              group="search.bar"
              order={1}
              label="Deep Search"
              symbol="sparkles"
              disabled={isSearching || deepSearchActive}
              enabled={open}
              onPress={onDeepSearch}
            >
            <button
              type="button"
              onClick={onDeepSearch}
              disabled={isSearching || deepSearchActive}
              aria-label="AI Deep Search"
              title="AI Deep Search"
              className="flex size-10 shrink-0 items-center justify-center gap-1.5 rounded-full bg-foreground text-sm font-medium text-background transition-colors hover:bg-foreground/90 disabled:opacity-70 sm:w-auto sm:px-4 md:h-8 md:px-3.5 md:text-xs"
            >
              {isSearching ? (
                <Loader2 className="size-4 animate-spin md:size-3.5" />
              ) : (
                <Sparkles className="size-4 md:size-3.5" />
              )}
              <span className="hidden sm:inline">{isSearching ? "Searching..." : "Deep Search"}</span>
            </button>
            </NativeSlot>
          ) : query.trim() && onAskAi ? (
            <button
              type="button"
              onClick={() => onAskAi(query)}
              className="flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-foreground px-4 text-sm font-medium text-background transition-colors hover:bg-foreground/90 md:h-8 md:px-3.5 md:text-xs"
            >
              <Sparkles className="size-4 md:size-3.5" />
              Ask AI
            </button>
          ) : (
            <span className="h-10 shrink-0 md:h-8" aria-hidden="true" />
          )}
        </div>
        </NativeSlot>
        <NativeSlot
          id="search.close"
          group="search.bar"
          order={2}
          label="Close search"
          symbol="xmark"
          enabled={open}
          onPress={onClose}
        >
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="flex size-[52px] shrink-0 items-center justify-center rounded-full border border-border bg-background text-foreground transition-transform hover:bg-muted active:scale-95 md:size-11"
          >
            <X className="size-6 md:size-5" />
          </button>
        </NativeSlot>
      </div>
    </div>
  )
}
