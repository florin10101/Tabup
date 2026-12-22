import { useEffect, useState, type ReactNode } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from '@/components/ui/drawer'
import { Spinner } from '@/components/ui/spinner'
import { DotField } from '@/components/marketing/dot-field'
import { cn } from '@/lib/utils'

function useIsDesktop() {
  const [isDesktop, setIsDesktop] = useState<boolean | null>(null)

  useEffect(() => {
    const query = window.matchMedia('(min-width: 768px)')
    const update = () => setIsDesktop(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])

  return isDesktop
}

/**
 * Tracks the on-screen keyboard through the visual viewport. Derived from live
 * viewport values on every change, so it returns to zero as soon as the keyboard closes.
 */
function useKeyboardViewport(enabled: boolean) {
  const [viewport, setViewport] = useState({ keyboardInset: 0, height: 0 })

  useEffect(() => {
    const vv = window.visualViewport
    if (!enabled || !vv) return

    const update = () => {
      const keyboardInset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop))
      setViewport((prev) =>
        prev.keyboardInset === keyboardInset && prev.height === vv.height
          ? prev
          : { keyboardInset, height: vv.height },
      )
    }

    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    window.addEventListener('orientationchange', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
      window.removeEventListener('orientationchange', update)
    }
  }, [enabled])

  return viewport
}

function BrandLogo({ className }: { className?: string }) {
  return (
    <img
      src="/tabup-logo.svg"
      alt="Tab Up"
      draggable={false}
      className={cn('pointer-events-none select-none [-webkit-touch-callout:none]', className)}
    />
  )
}

/**
 * Full-screen dark layer that sits behind the auth UI. The `dark` class is scoped
 * to this layer, so the auth surfaces rendered after it keep the light theme.
 */
const MIN_SPACE_FOR_BRAND = 120

function AuthBackdrop({
  showBrand,
  drawerHeight = 0,
  brandVisible = true,
}: {
  showBrand?: boolean
  drawerHeight?: number
  brandVisible?: boolean
}) {
  return (
    <div className="dark pointer-events-none fixed inset-0 isolate bg-background text-foreground [color-scheme:dark]">
      <DotField />
      {showBrand && (
        <div
          className="absolute inset-x-0 top-0 flex items-center justify-center overflow-hidden transition-[height] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]"
          style={{ height: `max(0px, calc(100% - ${drawerHeight}px))` }}
        >
          <BrandLogo
            className={cn(
              'size-16 transition-[opacity,scale] duration-200 dark:invert',
              brandVisible ? 'opacity-100' : 'scale-90 opacity-0',
            )}
          />
        </div>
      )}
    </div>
  )
}

/** Dark, full-screen page for transitional auth states such as the loading spinner. */
export function AuthDarkPage({ children }: { children: ReactNode }) {
  return (
    <main className="dark relative isolate flex min-h-svh flex-col items-center justify-center gap-4 bg-background p-6 text-center text-foreground [color-scheme:dark]">
      <DotField />
      {children}
    </main>
  )
}

export function AuthLoading() {
  return (
    <AuthDarkPage>
      <Spinner className="size-8" />
    </AuthDarkPage>
  )
}

interface AuthShellProps {
  title: string
  /** Drawer heading on mobile, where the backdrop already shows the Tab Up brand. */
  mobileTitle?: string
  description?: ReactNode
  /** Replaces the Tab Up logo in the card header (and drawer header on mobile). */
  icon?: ReactNode
  children?: ReactNode
  footer?: ReactNode
}

/**
 * Auth layout: a dark animated backdrop with the sign-in details in a light card
 * on desktop and a light bottom drawer on mobile.
 */
export function AuthShell({ title, mobileTitle, description, icon, children, footer }: AuthShellProps) {
  const isDesktop = useIsDesktop()
  const [drawerEl, setDrawerEl] = useState<HTMLDivElement | null>(null)
  const [drawerHeight, setDrawerHeight] = useState(0)
  const { keyboardInset, height: viewportHeight } = useKeyboardViewport(isDesktop === false)

  useEffect(() => {
    if (!drawerEl) return
    const update = () => setDrawerHeight(drawerEl.offsetHeight)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(drawerEl)
    return () => observer.disconnect()
  }, [drawerEl])

  return (
    <div className="fixed inset-0 overflow-y-auto">
      <AuthBackdrop
        showBrand={isDesktop === false}
        drawerHeight={drawerHeight + keyboardInset}
        brandVisible={viewportHeight === 0 || viewportHeight - drawerHeight >= MIN_SPACE_FOR_BRAND}
      />

      {isDesktop && (
        <div className="relative flex min-h-full items-center justify-center p-10">
          <div className="flex w-full max-w-sm flex-col gap-6">
            <Card className="rounded-3xl">
              <CardHeader className="gap-1 text-center">
                <div className="mx-auto mb-3 flex size-12 items-center justify-center">
                  {icon ?? <BrandLogo className="size-12" />}
                </div>
                <CardTitle className="text-2xl">{title}</CardTitle>
                {description && <CardDescription>{description}</CardDescription>}
              </CardHeader>
              {(children || footer) && (
                <CardContent className="flex flex-col gap-4">
                  {children}
                  {footer}
                </CardContent>
              )}
            </Card>
          </div>
        </div>
      )}

      {isDesktop === false && (
        <Drawer
          open
          dismissible={false}
          modal={false}
          shouldScaleBackground={false}
          noBodyStyles
          repositionInputs={false}
        >
          <DrawerContent
            ref={setDrawerEl}
            className="max-h-[90dvh] rounded-t-3xl bg-background text-foreground outline-none [transition:transform_0.5s_cubic-bezier(0.32,0.72,0,1),bottom_0.3s_cubic-bezier(0.32,0.72,0,1),max-height_0.3s_cubic-bezier(0.32,0.72,0,1),padding-bottom_0.3s_cubic-bezier(0.32,0.72,0,1)]"
            style={{
              bottom: keyboardInset,
              paddingBottom: keyboardInset > 0 ? 0 : 'var(--safe-bottom)',
              ...(keyboardInset > 0 && viewportHeight > 0 ? { maxHeight: viewportHeight * 0.9 } : null),
            }}
          >
            <div className="flex flex-col gap-1 px-6 pt-8 pb-4 text-center">
              {icon && <div className="mx-auto mb-3 flex size-12 items-center justify-center">{icon}</div>}
              <DrawerTitle className="text-2xl">{mobileTitle ?? title}</DrawerTitle>
              {description && <DrawerDescription>{description}</DrawerDescription>}
            </div>
            <div className="flex flex-col gap-4 overflow-y-auto px-6 pb-8">
              {children}
              {footer}
            </div>
          </DrawerContent>
        </Drawer>
      )}
    </div>
  )
}
