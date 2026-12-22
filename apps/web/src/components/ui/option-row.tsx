import * as React from 'react'
import { Loader2, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

type OptionRowProps = {
  icon: LucideIcon
  label: string
  loading?: boolean
  /** Render a non-interactive div (e.g. inside a file-input label) instead of a button. */
  as?: 'button' | 'div'
} & Omit<React.ComponentPropsWithoutRef<'button'>, 'children'>

export function OptionRow({ icon: Icon, label, loading, as = 'button', className, ...props }: OptionRowProps) {
  const classes = cn(
    'w-full flex items-center gap-3 px-4 py-3 text-left rounded-xl md:rounded-lg border border-border transition-colors hover:bg-muted/30 disabled:opacity-50 disabled:cursor-not-allowed',
    className,
  )
  const content = (
    <>
      <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted">
        {loading ? (
          <Loader2 className="size-4 animate-spin text-primary" />
        ) : (
          <Icon className="size-4 text-muted-foreground" />
        )}
      </div>
      <p className="text-sm">{label}</p>
    </>
  )

  if (as === 'div') return <div className={classes}>{content}</div>

  return (
    <button type="button" className={classes} {...props}>
      {content}
    </button>
  )
}
