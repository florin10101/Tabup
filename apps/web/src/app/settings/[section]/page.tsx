import { useEffect } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { SettingsSections } from '@/components/settings/settings-sections'
import { isSettingsSection } from '@/lib/settings/sections'

export default function SettingsSectionPage() {
  const navigate = useNavigate()
  const { section } = useParams<{ section: string }>()

  useEffect(() => {
    if (!section || !isSettingsSection(section)) {
      navigate('/settings', { replace: true })
    }
  }, [navigate, section])

  if (!section || !isSettingsSection(section)) {
    return null
  }

  return <SettingsSections section={section} />
}
