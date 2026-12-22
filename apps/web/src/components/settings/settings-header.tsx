import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NativeSlot } from '@/components/native/native-slot'

interface SettingsHeaderProps {
  title: string
  backHref: string
  backLabel: string
  /** Shows the divider once page content is scrolled under the header. */
  scrolled?: boolean
}

export function SettingsHeader({ title, backHref, backLabel, scrolled = false }: SettingsHeaderProps) {
  const navigate = useNavigate()

  return (
    <header
      className={`z-10 shrink-0 border-b bg-background pt-[env(safe-area-inset-top)] transition-colors duration-150 ${scrolled ? 'border-border' : 'border-transparent'}`}
    >
      <div className="mx-auto flex max-w-3xl items-center px-4 py-3">
        <NativeSlot
          id="settings.back"
          group="settings.header.leading"
          label={backLabel}
          symbol="chevron.left"
          onPress={() => navigate(backHref)}
        >
          <Button variant="ghost" size="icon" asChild>
            <Link to={backHref} aria-label={backLabel}>
              <ArrowLeft className="size-4" />
            </Link>
          </Button>
        </NativeSlot>
        <h1 className="min-w-0 flex-1 truncate px-2 text-center text-sm font-medium text-foreground">
          {title}
        </h1>
        <NativeSlot
          id="settings.close"
          group="settings.header.trailing"
          label="Close settings"
          symbol="xmark"
          onPress={() => navigate('/')}
        >
          <Button variant="ghost" size="icon" asChild>
            <Link to="/" aria-label="Close settings">
              <X className="size-4" />
            </Link>
          </Button>
        </NativeSlot>
      </div>
    </header>
  )
}
