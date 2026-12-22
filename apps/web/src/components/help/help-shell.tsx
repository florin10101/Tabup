import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NativeSlot } from '@/components/native/native-slot'
import { useReportFooterInset } from '@/lib/assistant/assistant-provider'
import { useScrollEdges } from '@/hooks/use-scroll-edges'

/** Page chrome for the help center: a pinned hairline header with Back on the
 * left and a close (X) on the right, outside the scroll container. Back returns
 * to the previous page in the browser history, falling back to `backHref` when
 * the page was opened directly. An optional `footer` renders as a pinned bar
 * below the scroll area, like the signal and expense pages. */
export function HelpShell({
  title,
  backHref,
  backLabel,
  footer,
  narrow = false,
  children,
}: {
  title: string
  backHref: string
  backLabel: string
  footer?: React.ReactNode
  /** Single narrow column for list and detail pages, so the header, body and
   * footer all share one width. */
  narrow?: boolean
  children: React.ReactNode
}) {
  const footerRef = useReportFooterInset()
  const scrollEdges = useScrollEdges()
  const location = useLocation()
  const navigate = useNavigate()
  const isIndex = location.pathname === '/help'
  const widthClass = narrow || isIndex ? 'max-w-3xl' : 'max-w-3xl xl:max-w-5xl'

  function handleBack() {
    if (window.history.length > 1) {
      navigate(-1)
    } else {
      navigate(backHref)
    }
  }

  return (
    <main className="flex h-dvh flex-col overflow-hidden bg-background">
      <header
        className={`z-10 shrink-0 border-b bg-background pt-[env(safe-area-inset-top)] transition-colors duration-150 ${scrollEdges.top ? 'border-border' : 'border-transparent'}`}
      >
        <div className={`mx-auto flex ${widthClass} items-center px-4 py-3`}>
          <NativeSlot id="help.back" group="help.header.leading" label={backLabel} symbol="chevron.left" onPress={handleBack}>
            <Button variant="ghost" size="icon" onClick={handleBack} aria-label={backLabel}>
              <ArrowLeft className="size-4" />
            </Button>
          </NativeSlot>
          <h1 className="min-w-0 flex-1 truncate px-2 text-center text-sm font-medium text-foreground">{title}</h1>
          <NativeSlot id="help.close" group="help.header.trailing" label="Close help center" symbol="xmark" onPress={() => navigate('/')}>
            <Button variant="ghost" size="icon" asChild>
              <Link to="/" aria-label="Close help center">
                <X className="size-4" />
              </Link>
            </Button>
          </NativeSlot>
        </div>
      </header>
      <div ref={scrollEdges.ref} onScroll={scrollEdges.onScroll} className="flex-1 overflow-y-auto overscroll-contain">
        <div className={`mx-auto ${widthClass} px-4 pt-4 ${footer ? 'pb-4' : 'pb-32 md:pb-16'}`}>{children}</div>
      </div>
      {footer && (
        <div
          ref={footerRef}
          className={`shrink-0 border-t bg-background transition-colors duration-150 ${scrollEdges.bottom ? 'border-border' : 'border-transparent'}`}
        >
          <div className={`mx-auto flex ${widthClass} items-center justify-between px-4 pb-[calc(0.75rem+var(--safe-bottom))] pt-3 md:pb-3`}>{footer}</div>
        </div>
      )}
    </main>
  )
}
