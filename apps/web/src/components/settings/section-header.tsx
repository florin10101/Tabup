import type { ReactNode } from 'react'

interface SectionHeaderProps {
  title: string
  description: ReactNode
  as?: 'h2' | 'h3'
}

export function SectionHeader({ title, description, as: Heading = 'h2' }: SectionHeaderProps) {
  return (
    <div className="grid gap-1">
      <Heading className={Heading === 'h2' ? 'text-base font-semibold' : 'text-sm font-semibold'}>
        {title}
      </Heading>
      <p className="text-sm text-muted-foreground text-pretty">{description}</p>
    </div>
  )
}
