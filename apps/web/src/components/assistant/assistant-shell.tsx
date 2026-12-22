import { useCallback, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { AssistantDock, AssistantPanel, AssistantPill } from '@/components/assistant/assistant-dock'
import { AssistantLaunchFabs } from '@/components/assistant/assistant-launch-fabs'
import { ChatsPanel } from '@/components/chats-panel/chats-panel'
import { GuideReturnBar } from '@/components/help/guide-return-bar'
import { UpgradePrompt } from '@/components/billing/upgrade-prompt'
import { useAssistantContext } from '@/lib/assistant/assistant-provider'

/**
 * Global two-column layout: whatever page is active on the left, the
 * assistant rail on the right when open. Mounted once above every route
 * so "Ask Anything" is launchable from any screen.
 */
export function AssistantShell({ children }: { children: React.ReactNode }) {
  const {
    assistant,
    fabAction,
    fabLabel,
    cameraAction,
    searchAction,
    isSearchOpen,
    dockHidden,
    isAuthed,
    footerInset,
    chatsPanelOpen,
    setChatsPanelOpen,
  } = useAssistantContext()
  // Never show the rail on logged-out screens even if `open` is stale from a
  // previous session (the assistant is account-scoped).
  const isOpen = assistant.open && isAuthed
  const isChatsPanelOpen = chatsPanelOpen && isAuthed
  const { pathname } = useLocation()
  const isSettingsOpen = pathname.startsWith('/settings')
  // One width shared by the open assistant chat and the chats list, so
  // switching between the two doesn't visibly resize the rail and the drag
  // handle resizes whichever one is showing.
  const [railWidth, setRailWidth] = useState(360)
  const railDragStartX = useRef<number | null>(null)
  const railDragStartWidth = useRef<number>(360)
  const [isDraggingRail, setIsDraggingRail] = useState(false)

  const handleRailKeyDown = useCallback((event: React.KeyboardEvent) => {
    const step = event.shiftKey ? 48 : 16
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      setRailWidth((width) => Math.min(600, width + step))
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      setRailWidth((width) => Math.max(260, width - step))
    }
  }, [])

  const handleRailDragStart = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      railDragStartX.current = e.clientX
      railDragStartWidth.current = railWidth
      setIsDraggingRail(true)
      document.body.style.cursor = 'col-resize'
      document.body.style.userSelect = 'none'

      const onMove = (moveEvent: MouseEvent) => {
        if (railDragStartX.current === null) return
        const delta = railDragStartX.current - moveEvent.clientX
        setRailWidth(Math.min(600, Math.max(260, railDragStartWidth.current + delta)))
      }
      const onUp = () => {
        railDragStartX.current = null
        setIsDraggingRail(false)
        document.body.style.cursor = ''
        document.body.style.userSelect = ''
        window.removeEventListener('mousemove', onMove)
        window.removeEventListener('mouseup', onUp)
      }
      window.addEventListener('mousemove', onMove)
      window.addEventListener('mouseup', onUp)
    },
    [railWidth],
  )

  // The right rail is one shared column: it shows the open chat when there
  // is one, otherwise falls back to the chats list while that's expanded.
  // Both the header's collapse toggle and this column key off the same
  // combined state, so opening a session from the list swaps the list for
  // the chat in place instead of closing one column and opening another.
  const railOpen = isOpen || isChatsPanelOpen

  // Returns to the chats list from a conversation opened by picking it
  // there - closes the open chat and re-expands the chats panel in its place.
  const handleBackToChats = useCallback(() => {
    assistant.changeOpen(false)
    setChatsPanelOpen(true)
  }, [assistant, setChatsPanelOpen])

  return (
    <div className="flex h-dvh w-full overflow-hidden">
      {/* Left: whatever page is active */}
      <div className="relative min-w-0 flex-1 overflow-hidden">
        {children}
        <GuideReturnBar />
        <UpgradePrompt />
      </div>

      {/* Drag handle + divider - desktop only, collapses to zero width when closed */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize assistant"
        aria-valuemin={260}
        aria-valuemax={600}
        aria-valuenow={railWidth}
        tabIndex={railOpen ? 0 : -1}
        data-dragging={isDraggingRail}
        onMouseDown={handleRailDragStart}
        onKeyDown={handleRailKeyDown}
        className="group relative z-50 hidden shrink-0 items-center justify-center overflow-visible outline-none md:flex"
        style={{
          width: railOpen ? 1 : 0,
          cursor: railOpen ? 'col-resize' : 'default',
          opacity: railOpen ? 1 : 0,
          pointerEvents: railOpen ? 'auto' : 'none',
          transition: isDraggingRail ? 'none' : 'width 0.3s ease-in-out, opacity 0.3s ease-in-out',
        }}
      >
        <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-border transition-all group-hover:w-[1.5px] group-hover:bg-primary/40 group-focus:w-[1.5px] group-focus:bg-foreground/25 group-data-[dragging=true]:w-[1.5px] group-data-[dragging=true]:bg-foreground/25" />
        <div className="absolute inset-y-0 left-1/2 w-4 -translate-x-1/2" />
        <div className="pointer-events-none absolute left-1/2 top-1/2 h-10 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-neutral-400 opacity-0 transition-[opacity,height] duration-200 ease-out group-hover:opacity-100 group-focus:opacity-100 group-data-[dragging=true]:h-16 group-data-[dragging=true]:opacity-100" />
      </div>

      {/* Right: shared rail - desktop only, real in-flow flex column. */}
      <div
        className="hidden shrink-0 flex-col overflow-hidden md:flex"
        style={{
          width: railOpen ? railWidth : 0,
          transition: isDraggingRail ? 'none' : 'width 0.3s ease-in-out',
          minWidth: 0,
        }}
      >
        {isOpen ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
            <div className="min-h-0 flex-1 overflow-hidden">
              <AssistantPanel
                assistant={assistant}
                onBack={handleBackToChats}
                composer={<AssistantPill assistant={assistant} />}
              />
            </div>
          </div>
        ) : isChatsPanelOpen ? (
          <ChatsPanel
            assistant={assistant}
            enabled={isAuthed}
            onClose={() => setChatsPanelOpen(false)}
          />
        ) : null}
      </div>

      {/* Mobile: full-screen chats panel overlay */}
      <div
        aria-hidden={!isChatsPanelOpen}
        className="fixed inset-0 z-40 bg-background md:hidden"
        style={{
          transform: isChatsPanelOpen ? 'translateY(0)' : 'translateY(100%)',
          visibility: isChatsPanelOpen ? 'visible' : 'hidden',
          transition: isChatsPanelOpen
            ? 'transform 0.3s ease-in-out, visibility 0s linear 0s'
            : 'transform 0.3s ease-in-out, visibility 0s linear 0.3s',
          pointerEvents: isChatsPanelOpen ? 'auto' : 'none',
        }}
      >
        {isAuthed && (
          <ChatsPanel
            assistant={assistant}
            enabled={isAuthed}
            nativeClose={isChatsPanelOpen}
            onClose={() => setChatsPanelOpen(false)}
          />
        )}
      </div>

      {/* Mobile full-screen overlay + composer */}
      {isAuthed && !dockHidden && (
        <AssistantDock assistant={assistant} onBack={handleBackToChats} />
      )}

      {/* Launcher FABs - hidden once the assistant or chats rail is open, the
          user is logged out, or the current page reports its own sticky footer. */}
      {isAuthed && !isOpen && !dockHidden && footerInset === 0 && (
        <AssistantLaunchFabs
          assistant={assistant}
          onAddExpense={fabAction ?? undefined}
          addLabel={fabLabel}
          onCamera={cameraAction ?? undefined}
          onSearch={searchAction ?? undefined}
          footerInset={footerInset}
          desktopHidden={isChatsPanelOpen}
          mobileHidden={isSearchOpen || isChatsPanelOpen || isSettingsOpen}
        />
      )}
    </div>
  )
}
