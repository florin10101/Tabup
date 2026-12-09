import { LegalPage } from '@/components/legal-page'
import { HEALTH_PRIVACY_DOCUMENT, PRIVACY_DOCUMENT, PRIVACY_NAV_TITLE } from '@/lib/legal-content'

export default function PrivacyPage() {
  return (
    <LegalPage
      navTitle={PRIVACY_NAV_TITLE}
      documents={[PRIVACY_DOCUMENT, HEALTH_PRIVACY_DOCUMENT]}
    />
  )
}
