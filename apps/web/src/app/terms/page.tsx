import { LegalPage } from '@/components/legal-page'
import { TERMS_DOCUMENT, TERMS_NAV_TITLE } from '@/lib/legal-content'

export default function TermsPage() {
  return <LegalPage navTitle={TERMS_NAV_TITLE} documents={[TERMS_DOCUMENT]} />
}
