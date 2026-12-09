import type { ReactNode } from 'react'

interface ChannelGroupProps {
  icon?: ReactNode
  title: string
  description?: string
  children: ReactNode
}

export function ChannelGroup({ icon, title, description, children }: ChannelGroupProps) {
  return (
    <section className="grid gap-5 border-t pt-6 first:border-t-0 first:pt-0">
      <div className="grid gap-1.5">
        <h3 className="flex items-center gap-2 text-base font-semibold">
          {icon && <span className="text-muted-foreground">{icon}</span>}
          {title}
        </h3>
        {description && <p className="text-sm text-muted-foreground text-pretty">{description}</p>}
      </div>
      <div className="grid gap-6">{children}</div>
    </section>
  )
}

interface ChannelStepProps {
  title: string
  description?: string
  children: ReactNode
}

export function ChannelStep({ title, description, children }: ChannelStepProps) {
  return (
    <div className="grid gap-1.5">
      <span className="text-sm text-muted-foreground">{title}</span>
      {children}
      {description && <p className="text-xs text-muted-foreground">{description}</p>}
    </div>
  )
}
