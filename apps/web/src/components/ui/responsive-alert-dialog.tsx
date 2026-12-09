
import * as React from 'react'
import { useMediaQuery } from '@/hooks/use-media-query'
import { titleCaseChildren } from '@/lib/utils'

import { X } from 'lucide-react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer'
import { Button } from '@/components/ui/button'

const ResponsiveAlertDialogContext = React.createContext<{ isDesktop: boolean }>({ isDesktop: true })

function useResponsiveAlertDialog() {
  return React.useContext(ResponsiveAlertDialogContext)
}

interface ResponsiveAlertDialogProps {
  children: React.ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

function ResponsiveAlertDialog({ children, open, onOpenChange }: ResponsiveAlertDialogProps) {
  const isDesktop = useMediaQuery('(min-width: 768px)')

  return (
    <ResponsiveAlertDialogContext.Provider value={{ isDesktop }}>
      {isDesktop ? (
        <AlertDialog open={open} onOpenChange={onOpenChange}>
          {children}
        </AlertDialog>
      ) : (
        <Drawer open={open} onOpenChange={onOpenChange}>
          {children}
        </Drawer>
      )}
    </ResponsiveAlertDialogContext.Provider>
  )
}

function ResponsiveAlertDialogContent({
  children,
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogContent>) {
  const { isDesktop } = useResponsiveAlertDialog()

  if (isDesktop) {
    return (
      <AlertDialogContent className={className} {...props}>
        {children}
      </AlertDialogContent>
    )
  }

  return (
    <DrawerContent className={className}>
      {children}
    </DrawerContent>
  )
}

function ResponsiveAlertDialogHeader({
  children,
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogHeader>) {
  const { isDesktop } = useResponsiveAlertDialog()

  if (isDesktop) {
    return (
      <AlertDialogHeader className={className} {...props}>
        {children}
      </AlertDialogHeader>
    )
  }

  return (
    <DrawerHeader className={className} {...props}>
      <div className="flex-1 min-w-0">{children}</div>
      <DrawerClose className="shrink-0 rounded-full p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
        <X className="size-4" />
        <span className="sr-only">Close</span>
      </DrawerClose>
    </DrawerHeader>
  )
}

function ResponsiveAlertDialogFooter({
  children,
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogFooter>) {
  const { isDesktop } = useResponsiveAlertDialog()

  if (isDesktop) {
    return (
      <AlertDialogFooter className={className} {...props}>
        {children}
      </AlertDialogFooter>
    )
  }

  return (
    <DrawerFooter className={className} {...props}>
      {children}
    </DrawerFooter>
  )
}

function ResponsiveAlertDialogTitle({
  children,
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogTitle>) {
  const { isDesktop } = useResponsiveAlertDialog()

  if (isDesktop) {
    return (
      <AlertDialogTitle className={className} {...props}>
        {titleCaseChildren(children)}
      </AlertDialogTitle>
    )
  }

  return (
    <DrawerTitle className={className} {...props}>
      {titleCaseChildren(children)}
    </DrawerTitle>
  )
}

function ResponsiveAlertDialogDescription({
  children,
  className,
  ...props
}: React.ComponentProps<typeof AlertDialogDescription>) {
  const { isDesktop } = useResponsiveAlertDialog()

  if (isDesktop) {
    return (
      <AlertDialogDescription className={className} {...props}>
        {children}
      </AlertDialogDescription>
    )
  }

  return (
    <DrawerDescription className={className} {...props}>
      {children}
    </DrawerDescription>
  )
}

function ResponsiveAlertDialogAction({
  children,
  className,
  onClick,
  disabled,
  ...props
}: React.ComponentProps<typeof AlertDialogAction>) {
  const { isDesktop } = useResponsiveAlertDialog()

  if (isDesktop) {
    return (
      <AlertDialogAction className={className} onClick={onClick} disabled={disabled} {...props}>
        {children}
      </AlertDialogAction>
    )
  }

  // On mobile, don't auto-close - let the parent control closing via onOpenChange
  return (
    <Button className={className} onClick={onClick} disabled={disabled}>
      {children}
    </Button>
  )
}

function ResponsiveAlertDialogCancel({
  children,
  className,
  disabled,
  ...props
}: React.ComponentProps<typeof AlertDialogCancel>) {
  const { isDesktop } = useResponsiveAlertDialog()

  if (isDesktop) {
    return (
      <AlertDialogCancel className={className} disabled={disabled} {...props}>
        {children}
      </AlertDialogCancel>
    )
  }

  return (
    <DrawerClose asChild>
      <Button variant="outline" className={className} disabled={disabled}>
        {children}
      </Button>
    </DrawerClose>
  )
}

export {
  ResponsiveAlertDialog,
  ResponsiveAlertDialogContent,
  ResponsiveAlertDialogHeader,
  ResponsiveAlertDialogFooter,
  ResponsiveAlertDialogTitle,
  ResponsiveAlertDialogDescription,
  ResponsiveAlertDialogAction,
  ResponsiveAlertDialogCancel,
}
