import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NativeSlot } from '@/components/native/native-slot'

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
  narrow?: boolean
  children: React.ReactNode
}) {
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
      <div className="flex-1 overflow-y-auto">
        <header className="sticky top-0 z-10 border-b bg-background pt-[env(safe-area-inset-top)]">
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
        <div className={`mx-auto ${widthClass} px-4 pt-8 ${footer ? 'pb-8' : 'pb-32 md:pb-16'}`}>{children}</div>
      </div>
      {footer && (
        <div className="shrink-0 border-t bg-background pb-[env(safe-area-inset-bottom)] md:pb-0">
          <div className={`mx-auto flex ${widthClass} items-center justify-between px-4 py-3`}>{footer}</div>
        </div>
      )}
    </main>
  )
}
