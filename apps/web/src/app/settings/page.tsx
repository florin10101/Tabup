import { useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { SettingsHub } from '@/components/settings/settings-hub'
import { LEGACY_TAB_TO_SECTION } from '@/lib/settings/sections'

export default function SettingsPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  useEffect(() => {
    const tab = searchParams.get('tab')
    if (!tab) return
    const section = LEGACY_TAB_TO_SECTION[tab]
    if (section) {
      navigate(`/settings/${section}`, { replace: true })
    }
  }, [navigate, searchParams])

  return <SettingsHub />
}
