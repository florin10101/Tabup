import { useEffect, useState } from 'react'
import {
  applyAdminTheme,
  readAdminPreferences,
  subscribeAdminPreferences,
  writeAdminPreferences,
  type AdminPreferences,
} from '@/lib/admin-preferences'

export function useAdminPreferences() {
  const [preferences, setPreferences] = useState<AdminPreferences>(() => readAdminPreferences())

  useEffect(() => {
    applyAdminTheme(preferences.theme)
    return subscribeAdminPreferences(setPreferences)
  }, [])

  const updatePreferences = (patch: Partial<AdminPreferences>) => {
    setPreferences(writeAdminPreferences(patch))
  }

  return { preferences, updatePreferences }
}
