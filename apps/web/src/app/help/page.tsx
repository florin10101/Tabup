import { HelpShell } from '@/components/help/help-shell'
import { HelpIndex } from '@/components/help/help-index'

export default function HelpPage() {
  return (
    <HelpShell title="Help center" backHref="/" backLabel="Back">
      <HelpIndex />
    </HelpShell>
  )
}
