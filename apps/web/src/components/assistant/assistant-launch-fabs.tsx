import type { CSSProperties } from "react"
import { Camera, Sparkles, Plus, Search } from "lucide-react"
import type { AssistantController } from "@/lib/assistant/use-assistant"
import { NativeSlot, NativeSlotGroup } from "@/components/native/native-slot"

/**
 * Floating launcher for the AI assistant, "add expense", and (mobile-only)
 * "camera" actions - launchable from any screen. Rendered only while the
 * assistant is closed and the chats rail is collapsed - AssistantShell
 * swaps it out for the open chat surface (rail on desktop, full-screen
 * sheet on mobile) and unmounts it while the chats list rail is open.
 *
 * Desktop keeps the stacked circular buttons pinned to the bottom-right
 * corner. Mobile groups camera, add, and search into one left-aligned pill
 * and keeps Ask AI as its own filled button on the right.
 *
 * `footerInset` lifts the launcher above the current page's own sticky
 * footer (e.g. the receipt/signal detail pages), so it never overlaps it.
 */
export function AssistantLaunchFabs({
  assistant,
  onAddExpense,
  addLabel = "Add expense",
  onCamera,
  onSearch,
  footerInset = 0,
  desktopHidden = false,
  mobileHidden = false,
}: {
  assistant: AssistantController
  onAddExpense?: () => void
  /** Accessible label for the secondary "+" action - swapped by the page
   * that owns it (e.g. to describe adding a signal instead of an expense). */
  addLabel?: string
  /** Mobile-only "open camera" action. Only the home page provides this -
   * elsewhere the pill simply omits the icon. */
  onCamera?: () => void
  /** "Open search" action. Only the home page provides this - elsewhere the
   * launcher simply omits the icon. */
  onSearch?: () => void
  footerInset?: number
  /** Hides the desktop launcher while the chats rail is open. */
  desktopHidden?: boolean
  /** Hides only the mobile bottom pill (e.g. while search is open and takes
   * its place) while leaving the desktop launcher untouched. */
  mobileHidden?: boolean
}) {
  const { changeOpen, textareaRef } = assistant

  const openAssistant = () => {
    changeOpen(true)
    setTimeout(() => textareaRef.current?.focus(), 50)
  }

  const bottomOffset = `calc(max(0.75rem, env(safe-area-inset-bottom)) + ${footerInset}px)`
  const mobileBottomOffset = `calc(${bottomOffset} + 0.375rem)`

  return (
    <>
      {/* Desktop: original stacked circles, right-anchored. */}
      <div
        className={`fixed right-4 bottom-0 z-50 hidden flex-col items-center gap-2.5 pb-(--bottom-offset) transition-[padding-bottom] duration-200 ease-in-out sm:right-5 md:pb-[calc(var(--bottom-offset)+0.625rem)] ${desktopHidden ? 'md:hidden' : 'md:flex'}`}
        style={{ "--bottom-offset": bottomOffset } as CSSProperties}
      >
        {onSearch && (
          <button
            type="button"
            onClick={onSearch}
            data-receipt-search-toggle
            className="flex size-11 shrink-0 items-center justify-center rounded-full border border-border bg-background text-foreground transition-transform hover:bg-muted active:scale-95"
            aria-label="Search"
          >
            <Search className="size-5" />
          </button>
        )}
        {onAddExpense && (
          <button
            type="button"
            onClick={onAddExpense}
            className="flex size-11 shrink-0 items-center justify-center rounded-full border border-border bg-background text-foreground transition-transform hover:bg-muted active:scale-95"
            aria-label={addLabel}
          >
            <Plus className="size-5" />
          </button>
        )}
        <button
          type="button"
          onClick={openAssistant}
          className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-transform hover:brightness-95 active:scale-95"
          aria-label="Ask AI assistant"
        >
          <Sparkles className="size-5" />
        </button>
      </div>

      {/* Mobile: one horizontal pill, left-aligned, grouping camera + add +
          search. Hidden while search is open so the search bar takes its place. */}
      <div
        className={`pointer-events-none fixed inset-x-0 bottom-0 z-50 justify-start pl-4 transition-[padding-bottom] duration-200 ease-in-out md:hidden ${mobileHidden ? "hidden" : "flex"}`}
        style={{ paddingBottom: mobileBottomOffset }}
      >
        <NativeSlotGroup id="fab.pill" group="floating.leading" className="pointer-events-auto flex items-center gap-0 rounded-full border border-border bg-background p-0">
          {onCamera && (
            <NativeSlot id="fab.camera" group="floating.leading" order={0} label="Open camera" symbol="camera" hidden={mobileHidden} outline={false} onPress={onCamera}>
              <button
                type="button"
                onClick={onCamera}
                className="flex size-[50px] shrink-0 items-center justify-center rounded-full text-foreground transition-colors hover:bg-muted active:scale-95"
                aria-label="Open camera"
              >
                <Camera className="size-6" />
              </button>
            </NativeSlot>
          )}
          {onAddExpense && (
            <NativeSlot id="fab.add" group="floating.leading" order={1} label={addLabel} symbol="plus" hidden={mobileHidden} outline={false} onPress={onAddExpense}>
              <button
                type="button"
                onClick={onAddExpense}
                className="flex size-[50px] shrink-0 items-center justify-center rounded-full text-foreground transition-colors hover:bg-muted active:scale-95"
                aria-label={addLabel}
              >
                <Plus className="size-6" />
              </button>
            </NativeSlot>
          )}
          {onSearch && (
            <NativeSlot id="fab.search" group="floating.leading" order={2} label="Search" symbol="magnifyingglass" hidden={mobileHidden} outline={false} onPress={onSearch}>
              <button
                type="button"
                onClick={onSearch}
                data-receipt-search-toggle
                className="flex size-[50px] shrink-0 items-center justify-center rounded-full text-foreground transition-colors hover:bg-muted active:scale-95"
                aria-label="Search"
              >
                <Search className="size-6" />
              </button>
            </NativeSlot>
          )}
        </NativeSlotGroup>
      </div>

      {/* Mobile: standalone Ask AI button, right-anchored. */}
      <div
        className={`pointer-events-none fixed right-4 bottom-0 z-50 transition-[padding-bottom] duration-200 ease-in-out md:hidden ${mobileHidden ? "hidden" : "block"}`}
        style={{ paddingBottom: mobileBottomOffset }}
      >
        <NativeSlot id="fab.assistant" group="floating.trailing" label="Ask AI assistant" symbol="sparkles" prominent hidden={mobileHidden} onPress={openAssistant}>
          <button
            type="button"
            onClick={openAssistant}
            className="pointer-events-auto flex size-[52px] shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-transform hover:brightness-95 active:scale-95"
            aria-label="Ask AI assistant"
          >
            <Sparkles className="size-6" />
          </button>
        </NativeSlot>
      </div>
    </>
  )
}
