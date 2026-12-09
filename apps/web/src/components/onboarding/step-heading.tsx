import type { LucideIcon } from "lucide-react"

interface StepHeadingProps {
  title: string
  description?: string
  icon?: LucideIcon
}

export function StepHeading({ title, description, icon: Icon }: StepHeadingProps) {
  return (
    <div className="flex flex-col items-center gap-2 text-center">
      {Icon && (
        <span className="mb-1 flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Icon className="size-5" aria-hidden="true" />
        </span>
      )}
      <h1 className="text-balance text-2xl font-semibold tracking-tight">{title}</h1>
      {description && (
        <p className="text-pretty text-sm text-muted-foreground">{description}</p>
      )}
    </div>
  )
}
