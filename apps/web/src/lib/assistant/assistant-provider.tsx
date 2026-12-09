import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useLocation } from 'react-router-dom'
import { onAuthStateChanged } from 'firebase/auth'
import { auth } from '@/lib/firebase'
import { useAssistant, type AssistantController } from './use-assistant'
import { revalidateChatSessions } from './use-chat-sessions'
import type { AssistantPageContext } from './types'

type AssistantContextValue = {
  assistant: AssistantController
  /** The current page's "Add expense" action, shown next to the floating
   * assistant pill on mobile. Pages that want it call setFabAction; the
   * shared shell renders it without needing to know which page is active. */
  fabAction: (() => void) | null
  setFabAction: (action: (() => void) | null) => void
  /** The current page's "open camera" action, shown as its own icon in the
   * mobile launcher pill (alongside chat and "+"). Only the home page sets
   * this - every other page leaves it null and the pill omits the icon. */
  cameraAction: (() => void) | null
  setCameraAction: (action: (() => void) | null) => void
  /** The current page's "open search" action, shown as its own icon in the
   * launcher (alongside chat, camera, and "+"). Only the home page sets
   * this - every other page leaves it null and the launcher omits the icon. */
  searchAction: (() => void) | null
  setSearchAction: (action: (() => void) | null) => void
  /** Whether the current page's floating search bar is open. Reported up
   * here (rather than kept page-local) so the shared launcher can hide the
   * mobile pill while search takes its place. */
  isSearchOpen: boolean
  setIsSearchOpen: (open: boolean | ((prev: boolean) => boolean)) => void
  /** Pages with a fullscreen surface (camera, lightbox, a modal) can hide the
   * floating launcher/mobile dock while it's up so it doesn't overlap. */
  dockHidden: boolean
  setDockHidden: (hidden: boolean) => void
  /** Whether there's a logged-in session - the assistant is account-scoped,
   * so the launcher FABs must stay hidden on the logged-out screens. */
  isAuthed: boolean
  /** Height (px) of the current page's own sticky footer, if any. The
   * launcher FABs add this to their bottom offset so they float above the
   * footer instead of overlapping it. See useReportFooterInset. */
  footerInset: number
  setFooterInset: (px: number) => void
  /** Which tab the home screen's Activity/Signals segmented control is on.
   * The home page reports this so the assistant's suggestions and the "+"
   * launcher can match - e.g. guide toward creating a signal while the
   * Signals tab is active. Irrelevant (and ignored) on every other route. */
  activeHomeTab: 'activity' | 'signals'
  setActiveHomeTab: (tab: 'activity' | 'signals') => void
  /** Label for the launcher's secondary "+" action, shown to screen readers.
   * The home page swaps this to describe the signals flow while that tab is
   * active; every other page keeps the "Add expense" default. */
  fabLabel: string
  setFabLabel: (label: string) => void
  /** Whether the collapsible chats panel (chat history + signal alert
   * chats) is expanded. Toggled from the header button; the panel itself
   * is rendered globally by AssistantShell so it's available on every route. */
  chatsPanelOpen: boolean
  setChatsPanelOpen: (open: boolean) => void
  /** Id of the help-article section nearest the top of the viewport. The
   * article page reports this so "this step" in chat resolves to the part
   * of the guide the user is actually reading. Ignored outside /help. */
  setHelpSection: (sectionId: string | null) => void
}

const AssistantContext = createContext<AssistantContextValue | null>(null)

function resolvePageContext(
  pathname: string,
  activeHomeTab: 'activity' | 'signals',
  helpSection: string | null,
): AssistantPageContext {
  if (pathname.startsWith('/settings')) return { type: 'settings' }
  if (pathname === '/help') return { type: 'help' }
  const helpMatch = pathname.match(/^\/help\/([^/]+)/)
  if (helpMatch?.[1]) {
    return {
      type: 'help',
      slug: decodeURIComponent(helpMatch[1]),
      section: helpSection ?? undefined,
    }
  }
  const receiptMatch = pathname.match(/^\/receipt\/([^/]+)/)
  if (receiptMatch?.[1]) return { type: 'receipt', id: decodeURIComponent(receiptMatch[1]) }
  const signalMatch = pathname.match(/^\/signals\/([^/]+)/)
  if (signalMatch?.[1]) return { type: 'signal', id: decodeURIComponent(signalMatch[1]) }
  if (pathname === '/' && activeHomeTab === 'signals') return { type: 'signals' }
  return { type: 'home' }
}

export function AssistantProvider({ children }: { children: ReactNode }) {
  const assistant = useAssistant({
    onSessionsChanged: revalidateChatSessions,
  })
  const location = useLocation()
  const [isAuthed, setIsAuthed] = useState(Boolean(auth.currentUser))
  const [chatsPanelOpen, setChatsPanelOpen] = useState(false)
  const [activeHomeTab, setActiveHomeTab] = useState<'activity' | 'signals'>('activity')
  const [helpSection, setHelpSection] = useState<string | null>(null)

  const { changeOpen, setPageContext } = assistant

  useEffect(() => {
    return onAuthStateChanged(auth, (user) => {
      setIsAuthed(Boolean(user))
      if (!user) {
        changeOpen(false)
        setChatsPanelOpen(false)
      }
    })
  }, [changeOpen])

  useEffect(() => {
    setPageContext(resolvePageContext(location.pathname, activeHomeTab, helpSection))
  }, [location.pathname, activeHomeTab, helpSection, setPageContext])

  const [fabAction, setFabActionState] = useState<(() => void) | null>(null)
  // useState setters treat a function argument as a functional updater, which
  // would immediately invoke a passed-in action instead of storing it. Always
  // wrap it so the action itself is what ends up in state.
  const setFabAction = useCallback((action: (() => void) | null) => {
    setFabActionState(() => action)
  }, [])
  const [cameraAction, setCameraActionState] = useState<(() => void) | null>(null)
  const setCameraAction = useCallback((action: (() => void) | null) => {
    setCameraActionState(() => action)
  }, [])
  const [searchAction, setSearchActionState] = useState<(() => void) | null>(null)
  const setSearchAction = useCallback((action: (() => void) | null) => {
    setSearchActionState(() => action)
  }, [])
  const [isSearchOpen, setIsSearchOpen] = useState(false)
  const [fabLabel, setFabLabel] = useState('Add expense')
  const [dockHidden, setDockHidden] = useState(false)
  // Not reset here on pathname change: useReportFooterInset's own cleanup
  // already zeroes this out when the outgoing page's footer unmounts.
  const [footerInset, setFooterInset] = useState(0)

  // fabAction/cameraAction are deliberately NOT reset here - every page that
  // sets them already clears its own action on unmount via its effect cleanup.
  // Resetting them on pathname change would race with the page's re-registration
  // (child effects run before parent) and wipe what the page just set.
  useEffect(() => {
    const onOnboarding = location.pathname.startsWith('/onboarding')
    setFabLabel('Add expense')
    setDockHidden(onOnboarding)
    setActiveHomeTab('activity')
    setIsSearchOpen(false)
    if (onOnboarding) {
      changeOpen(false)
      setChatsPanelOpen(false)
    }
  }, [location.pathname, changeOpen])

  const value = useMemo(
    () => ({
      assistant,
      fabAction,
      setFabAction,
      cameraAction,
      setCameraAction,
      searchAction,
      setSearchAction,
      isSearchOpen,
      setIsSearchOpen,
      fabLabel,
      setFabLabel,
      dockHidden,
      setDockHidden,
      isAuthed,
      footerInset,
      setFooterInset,
      activeHomeTab,
      setActiveHomeTab,
      chatsPanelOpen,
      setChatsPanelOpen,
      setHelpSection,
    }),
    [
      assistant,
      fabAction,
      setFabAction,
      cameraAction,
      setCameraAction,
      searchAction,
      setSearchAction,
      isSearchOpen,
      fabLabel,
      dockHidden,
      isAuthed,
      footerInset,
      activeHomeTab,
      chatsPanelOpen,
    ],
  )

  return <AssistantContext.Provider value={value}>{children}</AssistantContext.Provider>
}

export function useAssistantContext() {
  const value = useContext(AssistantContext)
  if (!value) throw new Error('useAssistantContext must be used within AssistantProvider')
  return value
}

/** Measures a page's own sticky footer and reports its height to the shared
 * assistant context so the launcher FABs float above it instead of
 * overlapping it. Returns a ref callback - attach it directly via
 * `ref={footerRef}` on the footer element. */
export function useReportFooterInset(): (el: HTMLElement | null) => void {
  const { setFooterInset } = useAssistantContext()
  const observerRef = useRef<ResizeObserver | null>(null)

  const detach = useCallback(() => {
    observerRef.current?.disconnect()
    observerRef.current = null
  }, [])

  const footerRef = useCallback(
    (el: HTMLElement | null) => {
      detach()
      if (!el) {
        setFooterInset(0)
        return
      }
      const report = () => setFooterInset(el.getBoundingClientRect().height)
      report()
      const observer = new ResizeObserver(report)
      observer.observe(el)
      observerRef.current = observer
    },
    [detach, setFooterInset],
  )

  useEffect(() => detach, [detach])

  return footerRef
}
