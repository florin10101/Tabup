import type { ReactNode } from "react"
import type { LucideIcon } from "lucide-react"

import { cn } from "@/lib/utils"

interface FeatureCardProps {
  icon: LucideIcon
  title: string
  description: string
  tag?: string
  className?: string
  children: ReactNode
}

export function FeatureCard({ icon: Icon, title, description, tag, className, children }: FeatureCardProps) {
  return (
    <article className={cn("flex h-full flex-col md:min-h-[286px] gap-4 rounded-2xl border bg-card p-5", className)}>
      <header className="flex items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Icon className="size-[18px]" aria-hidden="true" />
        </span>
        <h3 className="min-w-0 flex-1 text-base font-medium">{title}</h3>
        {tag && (
          <span className="shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
            {tag}
          </span>
        )}
      </header>
      <p className="text-pretty text-sm text-muted-foreground">{description}</p>
      <div aria-hidden="true" className="mt-auto flex flex-col gap-3 pt-1">
        {children}
      </div>
    </article>
  )
}
