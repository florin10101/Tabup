import { auth } from '@/lib/firebase'

export const THEME_STORAGE_KEY = 'tabup-theme'

export type AppThemeChoice = 'light' | 'dark' | 'system'

const THEME_VALUES: AppThemeChoice[] = ['light', 'dark', 'system']

export function isAppThemeChoice(value: unknown): value is AppThemeChoice {
  return typeof value === 'string' && THEME_VALUES.includes(value as AppThemeChoice)
}

/** next-themes stores the choice as a plain string under THEME_STORAGE_KEY. */
export function readLocalTheme(): AppThemeChoice | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY)
    return isAppThemeChoice(raw) ? raw : null
  } catch {
    return null
  }
}

async function authHeaders(): Promise<HeadersInit | null> {
  const user = auth.currentUser
  if (!user) return null
  const token = await user.getIdToken()
  if (!token) return null
  return { Authorization: `Bearer ${token}` }
}

export async function fetchAccountTheme(): Promise<{
  theme: AppThemeChoice | null
  resolvedTheme: AppThemeChoice
} | null> {
  const headers = await authHeaders()
  if (!headers) return null

  const response = await fetch('/api/settings/appearance', { headers })
  if (!response.ok) return null

  const data = await response.json()
  return {
    theme: isAppThemeChoice(data.theme) ? data.theme : null,
    resolvedTheme: isAppThemeChoice(data.resolvedTheme) ? data.resolvedTheme : 'light',
  }
}

export async function saveAccountTheme(theme: AppThemeChoice): Promise<AppThemeChoice | null> {
  const headers = await authHeaders()
  if (!headers) return null

  const response = await fetch('/api/settings/appearance', {
    method: 'PATCH',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ theme }),
  })
  if (!response.ok) return null

  const data = await response.json()
  return isAppThemeChoice(data.theme) ? data.theme : theme
}
