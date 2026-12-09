import * as React from 'react'

import { cn } from '@/lib/utils'

/**
 * Desktop-only scrim that fades in on `group-hover` and holds row actions (e.g. delete)
 * over the trailing edge of a card. Its fill is the card's hovered background
 * (`bg-card` + `hover:bg-muted/50`), so it blends into the card in both light and dark mode.
 * The parent must be `group relative` with a matching rounded radius.
 */
function HoverActionOverlay({
  className,
  children,
  ...props
}: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="hover-action-overlay"
      className={cn(
        'pointer-events-none absolute inset-y-0 right-0 hidden items-center justify-end rounded-r-2xl bg-gradient-to-l from-[color-mix(in_oklab,var(--card),var(--muted)_50%)] via-[color-mix(in_oklab,var(--card),var(--muted)_50%)] to-transparent pr-2 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 md:flex',
        className,
      )}
      {...props}
    >
      <div className="pointer-events-auto flex items-center">{children}</div>
    </div>
  )
}

export { HoverActionOverlay }
