import { Link } from 'react-router-dom'
import { BookOpen, Check } from 'lucide-react'

interface DoneStepProps {
  firstName: string
}

export function DoneStep({ firstName }: DoneStepProps) {
  return (
    <div className="flex flex-col items-center gap-8 text-center">
      <div className="relative flex items-center justify-center">
        <span
          aria-hidden="true"
          className="absolute size-28 rounded-full bg-success/25 opacity-0 animate-pulse-once"
        />
        <span className="relative flex size-20 items-center justify-center rounded-full bg-success-solid text-success-foreground shadow-lg motion-safe:animate-in motion-safe:zoom-in-50 motion-safe:duration-500">
          <Check className="size-10" strokeWidth={2.5} aria-hidden="true" />
        </span>
      </div>
      <div className="flex flex-col gap-2">
        <h1 className="text-balance text-3xl font-semibold tracking-tight">
          You&apos;re all set{firstName ? `, ${firstName}` : ''}
        </h1>
        <p className="text-pretty text-base text-muted-foreground">Let&apos;s add your first receipt.</p>
      </div>
      <Link
        to="/help"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <BookOpen className="size-4" aria-hidden="true" />
        Browse the help center
      </Link>
    </div>
  )
}
