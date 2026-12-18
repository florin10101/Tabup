'use client'

import * as React from 'react'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useKeyboardOpen } from '@/hooks/use-keyboard-open'
import { cn, titleCaseChildren } from '@/lib/utils'
import { Check, ChevronLeft, Trash2, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { NativeSlot } from '@/components/native/native-slot'
import { Spinner } from '@/components/ui/spinner'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
  DrawerTrigger,
} from '@/components/ui/drawer'

/*
 * One shared dialog (desktop) / bottom sheet (mobile).
 *
 * Every part has a fixed layout. Buttons in the four corners (back, close, and
 * the footer actions) sit 12px from the edge; all other content sits 16px from
 * the edge. A title alone is vertically centered with the buttons; when a visible
 * description sits under it, the buttons align to the top instead. The header
 * title is centered when both the back and close buttons
 * show, and gets 2px extra left inset when there is no back button. The header
 * and footer dividers are automatic: each fades in only while body content is
 * scrolled underneath that edge, so short dialogs show none. Variation comes
 * only from the props below, never from className:
 *
 *   <ResponsiveDialog open onOpenChange>
 *     <ResponsiveDialogContent size height>
 *       <ResponsiveDialogHeader onBack showClose>
 *         <ResponsiveDialogTitle />
 *         <ResponsiveDialogDescription srOnly />
 *       </ResponsiveDialogHeader>
 *       <ResponsiveDialogBody>...</ResponsiveDialogBody>
 *       <ResponsiveDialogFooter stacked>
 *         <Button />
 *         <ResponsiveDialogConfirm />
 *       </ResponsiveDialogFooter>
 *     </ResponsiveDialogContent>
 *   </ResponsiveDialog>
 */

const ResponsiveDialogContext = React.createContext<{
  isDesktop: boolean
  close: () => void
}>({ isDesktop: true, close: () => {} })

function useResponsiveDialog() {
  return React.useContext(ResponsiveDialogContext)
}

interface ScrollEdges {
  /** Body content is scrolled underneath the header. */
  top: boolean
  /** Body content continues underneath the footer. */
  bottom: boolean
}

const ScrollEdgesContext = React.createContext<{
  edges: ScrollEdges
  setEdges: (next: ScrollEdges) => void
}>({ edges: { top: false, bottom: false }, setEdges: () => {} })

function ScrollEdgesProvider({ children }: { children: React.ReactNode }) {
  const [edges, setEdgesState] = React.useState<ScrollEdges>({ top: false, bottom: false })

  const setEdges = React.useCallback((next: ScrollEdges) => {
    setEdgesState((prev) => (prev.top === next.top && prev.bottom === next.bottom ? prev : next))
  }, [])

  const value = React.useMemo(() => ({ edges, setEdges }), [edges, setEdges])

  return <ScrollEdgesContext.Provider value={value}>{children}</ScrollEdgesContext.Provider>
}

interface ResponsiveDialogProps {
  children: React.ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

// While a mobile drawer is open, its bg-black/50 overlay darkens the page.
// iOS Safari re-samples the page and animates the top safe-area/toolbar tint,
// causing a flicker. Explicitly driving the theme-color meta to the blended
// overlay color (black 50% over the white page = #808080) keeps it stable.
function useModalThemeColor(active: boolean) {
  React.useEffect(() => {
    if (!active || typeof document === 'undefined') return
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (!meta) return
    const previous = meta.getAttribute('content')
    meta.setAttribute('content', '#808080')
    return () => {
      meta.setAttribute('content', previous ?? '#ffffff')
    }
  }, [active])
}

function ResponsiveDialog({ children, open, onOpenChange }: ResponsiveDialogProps) {
  const isDesktop = useMediaQuery('(min-width: 768px)')

  useModalThemeColor(!isDesktop && !!open)

  const contextValue = React.useMemo(
    () => ({ isDesktop, close: () => onOpenChange?.(false) }),
    [isDesktop, onOpenChange],
  )

  return (
    <ResponsiveDialogContext.Provider value={contextValue}>
      {isDesktop ? (
        <Dialog open={open} onOpenChange={onOpenChange}>
          {children}
        </Dialog>
      ) : (
        <Drawer open={open} onOpenChange={onOpenChange} shouldScaleBackground={false} noBodyStyles fixed>
          {children}
        </Drawer>
      )}
    </ResponsiveDialogContext.Provider>
  )
}

function ResponsiveDialogTrigger({
  children,
  ...props
}: React.ComponentProps<typeof DialogTrigger>) {
  const { isDesktop } = useResponsiveDialog()

  if (isDesktop) {
    return <DialogTrigger {...props}>{children}</DialogTrigger>
  }

  return <DrawerTrigger {...props}>{children}</DrawerTrigger>
}

interface ResponsiveDialogContentProps {
  children: React.ReactNode
  /** Desktop width. `default` is 400px, `wide` is 480px. */
  size?: 'default' | 'wide'
  /**
   * Mobile sheet height. `auto` caps at 60% of the screen, `tall` at 92%, and
   * `full` fills the screen edge to edge. Desktop is capped at 65vh, or 72vh
   * for `tall` and `full`.
   */
  height?: 'auto' | 'tall' | 'full'
}

function ResponsiveDialogContent({ children, size = 'default', height = 'auto' }: ResponsiveDialogContentProps) {
  const { isDesktop } = useResponsiveDialog()
  const isKeyboardOpen = useKeyboardOpen()

  if (isDesktop) {
    return (
      <DialogContent
        showCloseButton={false}
        className={cn(
          'flex flex-col gap-0 overflow-hidden rounded-3xl p-0',
          size === 'wide' ? 'sm:max-w-[480px]' : 'sm:max-w-[400px]',
          height === 'auto' ? 'max-h-[65vh]' : 'max-h-[72vh]',
        )}
      >
        <ScrollEdgesProvider>{children}</ScrollEdgesProvider>
      </DialogContent>
    )
  }

  return (
    <DrawerContent
      data-keyboard-open={isKeyboardOpen}
      className={cn(
        'flex flex-col',
        height === 'auto' && '!max-h-[60dvh]',
        height === 'tall' && '!max-h-[92dvh]',
        height === 'full' && '!mt-0 !h-dvh !max-h-dvh !rounded-none !border-t-0 pt-[env(safe-area-inset-top)]',
        // dvh accounts for the keyboard on iOS; the safe-area inset is only
        // added while the keyboard is closed.
        !isKeyboardOpen && 'pb-[env(safe-area-inset-bottom)]',
      )}
    >
      <ScrollEdgesProvider>{children}</ScrollEdgesProvider>
    </DrawerContent>
  )
}

interface ResponsiveDialogHeaderProps {
  children: React.ReactNode
  /** Shows a back button on the left. */
  onBack?: () => void
  /** Disables the back button, e.g. while saving. */
  backDisabled?: boolean
  /** Shows the close button on the right. */
  showClose?: boolean
  /** Keeps the divider under the header visible even when the body is not scrolled. */
  divided?: boolean
  /** A trailing action (e.g. `ResponsiveDialogHeaderAction`) shown to the left of the close button. */
  action?: React.ReactNode
}

function ResponsiveDialogHeader({
  children,
  onBack,
  backDisabled,
  showClose = true,
  divided = false,
  action,
}: ResponsiveDialogHeaderProps) {
  const { isDesktop, close } = useResponsiveDialog()
  const { edges } = React.useContext(ScrollEdgesContext)
  const Close = isDesktop ? DialogClose : DrawerClose
  const slotId = React.useId()

  return (
    <div
      data-slot="responsive-dialog-header"
      className={cn(
        'flex shrink-0 items-center gap-2 border-b border-transparent p-3 transition-colors duration-150 has-[[data-description-visible]]:items-start',
        (divided || edges.top) && 'border-border',
      )}
    >
      {onBack && (
        <NativeSlot
          id={`modal.back${slotId}`}
          group="modal.header.leading"
          label="Back"
          symbol="chevron.left"
          disabled={backDisabled}
          onPress={onBack}
        >
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 shrink-0"
            onClick={onBack}
            disabled={backDisabled}
            aria-label="Back"
          >
            <ChevronLeft className="size-4" />
          </Button>
        </NativeSlot>
      )}
      <div
        className={cn(
          'flex min-h-8 min-w-0 flex-1 flex-col justify-center px-1',
          onBack && showClose && 'text-center',
          !onBack && 'pl-1.5',
        )}
      >
        {children}
      </div>
      {action}
      {showClose && (
        <NativeSlot
          id={`modal.close${slotId}`}
          group="modal.header.trailing"
          order={1}
          label="Close"
          symbol="xmark"
          onPress={close}
        >
          <Close asChild>
            <Button type="button" variant="ghost" size="icon" className="size-8 shrink-0">
              <X className="size-4" />
              <span className="sr-only">Close</span>
            </Button>
          </Close>
        </NativeSlot>
      )}
    </div>
  )
}

function ResponsiveDialogBody({ children, onScroll, ...props }: Omit<React.ComponentProps<'div'>, 'className'>) {
  const ref = React.useRef<HTMLDivElement>(null)
  const { setEdges } = React.useContext(ScrollEdgesContext)

  const updateEdges = React.useCallback(() => {
    const el = ref.current
    if (!el) return
    setEdges({
      top: el.scrollTop > 0,
      bottom: el.scrollTop + el.clientHeight < el.scrollHeight - 1,
    })
  }, [setEdges])

  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    updateEdges()

    const resizeObserver = new ResizeObserver(updateEdges)
    resizeObserver.observe(el)
    const mutationObserver = new MutationObserver(updateEdges)
    mutationObserver.observe(el, { childList: true, subtree: true, characterData: true })

    return () => {
      resizeObserver.disconnect()
      mutationObserver.disconnect()
      setEdges({ top: false, bottom: false })
    }
  }, [updateEdges, setEdges])

  return (
    <div
      ref={ref}
      data-slot="responsive-dialog-body"
      data-vaul-no-drag
      className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-4 pb-4 pt-1 [&:has(+[data-slot=responsive-dialog-footer])]:pb-1 [&>*]:shrink-0"
      onScroll={(event) => {
        updateEdges()
        onScroll?.(event)
      }}
      {...props}
    >
      {children}
    </div>
  )
}

interface ResponsiveDialogFooterProps {
  children: React.ReactNode
  /** Full-width text buttons: stacked on mobile, side by side on desktop. */
  stacked?: boolean
}

function ResponsiveDialogFooter({ children, stacked = false }: ResponsiveDialogFooterProps) {
  const { edges } = React.useContext(ScrollEdgesContext)

  return (
    <div
      data-slot="responsive-dialog-footer"
      className={cn(
        'flex shrink-0 gap-3 border-t border-transparent px-3 pb-3 pt-3 transition-colors duration-150',
        stacked ? 'flex-col-reverse md:flex-row md:[&>*]:flex-1' : 'items-center justify-between',
        edges.bottom && 'border-border',
      )}
    >
      {children}
    </div>
  )
}

function ResponsiveDialogTitle({ children }: { children: React.ReactNode }) {
  const { isDesktop } = useResponsiveDialog()
  const Title = isDesktop ? DialogTitle : DrawerTitle

  return <Title className="text-pretty py-1 text-base font-medium leading-6">{titleCaseChildren(children)}</Title>
}

function ResponsiveDialogDescription({
  children,
  srOnly = false,
}: {
  children: React.ReactNode
  /** Keeps the description for screen readers only. */
  srOnly?: boolean
}) {
  const { isDesktop } = useResponsiveDialog()
  const Description = isDesktop ? DialogDescription : DrawerDescription

  return (
    <Description
      data-description-visible={srOnly ? undefined : ''}
      className={cn('text-pretty text-sm text-muted-foreground', srOnly && 'sr-only')}
    >
      {children}
    </Description>
  )
}

interface ResponsiveDialogConfirmProps {
  /** Accessible name, e.g. "Save tags". */
  label: string
  onClick: () => void
  loading?: boolean
  disabled?: boolean
}

/** The green check button every form dialog uses to save, pinned to the right of the footer. */
function ResponsiveDialogConfirm({ label, onClick, loading = false, disabled = false }: ResponsiveDialogConfirmProps) {
  const slotId = React.useId()

  return (
    <NativeSlot
      id={`modal.confirm${slotId}`}
      group="modal.footer.trailing"
      order={1}
      label={label}
      symbol="checkmark"
      prominent
      disabled={disabled || loading}
      onPress={onClick}
    >
      <Button
        type="button"
        size="icon"
        onClick={onClick}
        disabled={disabled || loading}
        aria-label={label}
        title={label}
        className="ml-auto bg-success-solid text-success-foreground hover:bg-success-solid-hover"
      >
        {loading ? <Spinner className="size-4" /> : <Check className="size-4" />}
      </Button>
    </NativeSlot>
  )
}

interface ResponsiveDialogSecondaryProps {
  /** Accessible name, e.g. "Cancel" or "Clear". */
  label: string
  /** SF Symbol for the native control. */
  symbol?: string
  onClick: () => void
  disabled?: boolean
  children?: React.ReactNode
}

/** A footer text button (Cancel, Clear) that can be drawn as a native liquid glass control. */
function ResponsiveDialogSecondary({
  label,
  symbol = 'xmark',
  onClick,
  disabled = false,
  children,
}: ResponsiveDialogSecondaryProps) {
  const slotId = React.useId()

  return (
    <NativeSlot
      id={`modal.secondary${slotId}`}
      group="modal.footer.leading"
      order={0}
      label={label}
      symbol={symbol}
      disabled={disabled}
      onPress={onClick}
    >
      <Button type="button" variant="ghost" onClick={onClick} disabled={disabled} className="text-muted-foreground">
        {children ?? label}
      </Button>
    </NativeSlot>
  )
}

interface ResponsiveDialogHeaderActionProps {
  /** Accessible name, e.g. "Clear". */
  label: string
  /** SF Symbol for the native control. */
  symbol?: string
  onClick: () => void
  disabled?: boolean
}

/** A text button (e.g. Clear) in the header's right side that can be drawn as a native liquid glass control. */
function ResponsiveDialogHeaderAction({
  label,
  symbol = 'arrow.counterclockwise',
  onClick,
  disabled = false,
}: ResponsiveDialogHeaderActionProps) {
  const slotId = React.useId()

  return (
    <NativeSlot
      id={`modal.headerAction${slotId}`}
      group="modal.header.trailing"
      order={0}
      label={label}
      symbol={symbol}
      disabled={disabled}
      onPress={onClick}
    >
      <Button
        type="button"
        variant="ghost"
        onClick={onClick}
        disabled={disabled}
        className="h-8 shrink-0 px-3 text-muted-foreground"
      >
        {label}
      </Button>
    </NativeSlot>
  )
}

interface ResponsiveDialogDestructiveProps {
  /** Accessible name, e.g. "Delete email". */
  label: string
  onClick: () => void
  disabled?: boolean
}

/** The trash icon button a dialog footer uses to delete the item being edited, pinned to the left. */
function ResponsiveDialogDestructive({ label, onClick, disabled = false }: ResponsiveDialogDestructiveProps) {
  const slotId = React.useId()

  return (
    <NativeSlot
      id={`modal.destructive${slotId}`}
      group="modal.footer.leading"
      order={0}
      label={label}
      symbol="trash"
      disabled={disabled}
      onPress={onClick}
    >
      <Button
        type="button"
        variant="trash"
        size="icon"
        onClick={onClick}
        disabled={disabled}
        aria-label={label}
        title={label}
      >
        <Trash2 className="size-4" />
      </Button>
    </NativeSlot>
  )
}

export {
  ResponsiveDialog,
  ResponsiveDialogTrigger,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogBody,
  ResponsiveDialogFooter,
  ResponsiveDialogTitle,
  ResponsiveDialogDescription,
  ResponsiveDialogConfirm,
  ResponsiveDialogSecondary,
  ResponsiveDialogHeaderAction,
  ResponsiveDialogDestructive,
}
