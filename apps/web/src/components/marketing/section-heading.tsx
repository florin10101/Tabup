import type { LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"

interface SectionHeadingProps {
  icon: LucideIcon
  title: string
  description: string
  align?: "center" | "left"
}

export function SectionHeading({ icon: Icon, title, description, align = "center" }: SectionHeadingProps) {
  return (
    <div
      className={cn(
        "flex flex-col gap-3",
        align === "center" ? "items-center text-center" : "items-start text-left",
      )}
    >
      <span className="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <h2 className="text-balance text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h2>
      <p className="max-w-xl text-pretty text-base text-muted-foreground">{description}</p>
    </div>
  )
}
