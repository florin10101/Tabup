import { useSyncExternalStore, type ComponentType } from 'react'
import { useTheme } from 'next-themes'
import { Monitor, Moon, Sun } from 'lucide-react'
import { NativeSlot, NativeSlotGroup } from '@/components/native/native-slot'
import { saveAccountTheme, type AppThemeChoice } from '@/lib/appearance-settings'
import { cn } from '@/lib/utils'

const THEME_OPTIONS: {
  value: AppThemeChoice
  label: string
  description: string
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>
}[] = [
  { value: 'light', label: 'Light', description: 'Bright background, best in daylight', icon: Sun },
  { value: 'dark', label: 'Dark', description: 'Easier on the eyes at night', icon: Moon },
  { value: 'system', label: 'System', description: 'Match your device setting', icon: Monitor },
]

const subscribe = () => () => {}

export function AppearanceSettings() {
  const { theme, resolvedTheme, setTheme } = useTheme()
  // next-themes only knows the saved theme on the client; avoid a hydration mismatch.
  const mounted = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  )
  const selected = mounted ? (theme ?? 'light') : null

  const handleSelect = (value: AppThemeChoice) => {
    setTheme(value)
    void saveAccountTheme(value).catch((error) => {
      console.error('Failed to save appearance settings:', error)
    })
  }

  return (
    <div className="grid gap-1.5">
      <span id="theme-label" className="text-sm text-muted-foreground">
        Theme
      </span>
      <NativeSlotGroup id="settings.theme" group="settings.theme" role="radiogroup" aria-labelledby="theme-label" className="grid gap-2 sm:grid-cols-3">
        {THEME_OPTIONS.map((option, index) => {
          const isSelected = selected === option.value
          const symbol = option.value === 'light' ? 'sun.max' : option.value === 'dark' ? 'moon' : 'circle.lefthalf.filled'
          return (
            <NativeSlot
              key={option.value}
              id={`settings.theme.${option.value}`}
              group="settings.theme"
              order={index}
              label={option.label}
              symbol={symbol}
              selected={isSelected}
              outline={false}
              onPress={() => handleSelect(option.value)}
            >
              <button
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => handleSelect(option.value)}
                className={cn(
                  'flex items-center gap-3 rounded-lg border bg-card px-3 py-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex-col sm:items-start',
                  isSelected && 'border-foreground ring-1 ring-foreground',
                )}
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                  <option.icon className="size-4" aria-hidden />
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="text-sm font-medium text-foreground">{option.label}</span>
                  <span className="text-pretty text-xs text-muted-foreground">{option.description}</span>
                </span>
              </button>
            </NativeSlot>
          )
        })}
      </NativeSlotGroup>
      {mounted && theme === 'system' && (
        <p className="px-1 text-xs text-muted-foreground">
          Your device is currently set to {resolvedTheme === 'dark' ? 'dark' : 'light'} mode.
        </p>
      )}
    </div>
  )
}
