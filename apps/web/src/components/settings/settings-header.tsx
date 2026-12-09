import { Link } from 'react-router-dom'
import { ArrowLeft, X } from 'lucide-react'
import { Button } from '@/components/ui/button'

interface SettingsHeaderProps {
  title: string
  backHref: string
  backLabel: string
}

export function SettingsHeader({ title, backHref, backLabel }: SettingsHeaderProps) {
  return (
    <header className="sticky top-0 z-10 border-b bg-background pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex max-w-3xl items-center px-4 py-3">
        <Button variant="ghost" size="icon" asChild>
          <Link to={backHref} aria-label={backLabel}>
            <ArrowLeft className="size-4" />
          </Link>
        </Button>
        <h1 className="min-w-0 flex-1 truncate px-2 text-center text-sm font-medium text-foreground">
          {title}
        </h1>
        <Button variant="ghost" size="icon" asChild>
          <Link to="/" aria-label="Close settings">
            <X className="size-4" />
          </Link>
        </Button>
      </div>
    </header>
  )
}
