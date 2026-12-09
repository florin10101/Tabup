export type AdminThemeMode = 'light' | 'dark'
export type AdminTrendChartType = 'bar' | 'line' | 'area'

export interface AdminPreferences {
  theme: AdminThemeMode
  chartType: AdminTrendChartType
}

const STORAGE_KEY = 'receiptly-admin-preferences'
const CHANGE_EVENT = 'receiptly-admin-preferences'

export const ADMIN_THEME_OPTIONS: Array<{ value: AdminThemeMode; label: string; description: string }> = [
  { value: 'light', label: 'Light', description: 'Bright surfaces for daytime use.' },
  { value: 'dark', label: 'Dark', description: 'Dim surfaces for low-light viewing.' },
]

export const ADMIN_CHART_TYPE_OPTIONS: Array<{ value: AdminTrendChartType; label: string; description: string }> = [
  { value: 'bar', label: 'Bar', description: 'Compare daily values side by side.' },
  { value: 'line', label: 'Line', description: 'Follow trends across the period.' },
  { value: 'area', label: 'Area', description: 'Emphasize volume under the trend.' },
]

const DEFAULT_PREFERENCES: AdminPreferences = {
  theme: 'light',
  chartType: 'bar',
}

function isTheme(value: unknown): value is AdminThemeMode {
  return value === 'light' || value === 'dark'
}

function isChartType(value: unknown): value is AdminTrendChartType {
  return value === 'bar' || value === 'line' || value === 'area'
}

export function readAdminPreferences(): AdminPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_PREFERENCES }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_PREFERENCES }
    const parsed = JSON.parse(raw) as Partial<AdminPreferences>
    return {
      theme: isTheme(parsed.theme) ? parsed.theme : DEFAULT_PREFERENCES.theme,
      chartType: isChartType(parsed.chartType) ? parsed.chartType : DEFAULT_PREFERENCES.chartType,
    }
  } catch {
    return { ...DEFAULT_PREFERENCES }
  }
}

export function writeAdminPreferences(patch: Partial<AdminPreferences>): AdminPreferences {
  const next = { ...readAdminPreferences(), ...patch }
  if (!isTheme(next.theme)) next.theme = DEFAULT_PREFERENCES.theme
  if (!isChartType(next.chartType)) next.chartType = DEFAULT_PREFERENCES.chartType
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  applyAdminTheme(next.theme)
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: next }))
  return next
}

/**
 * Admin theme is applied through AppThemeProvider's forcedTheme while on /admin.
 * This keeps meta theme-color in sync when preferences change; the .dark class
 * itself is owned by next-themes.
 */
export function applyAdminTheme(theme: AdminThemeMode = readAdminPreferences().theme) {
  if (typeof document === 'undefined') return
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (meta) meta.content = theme === 'dark' ? '#0a0a0a' : '#ffffff'
}

export function subscribeAdminPreferences(listener: (prefs: AdminPreferences) => void) {
  const handler = (event: Event) => {
    if (event instanceof CustomEvent && event.detail) {
      listener(event.detail as AdminPreferences)
      return
    }
    listener(readAdminPreferences())
  }
  window.addEventListener(CHANGE_EVENT, handler)
  window.addEventListener('storage', handler)
  return () => {
    window.removeEventListener(CHANGE_EVENT, handler)
    window.removeEventListener('storage', handler)
  }
}
