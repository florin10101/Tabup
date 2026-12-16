import { useState } from 'react'
import useSWR from 'swr'
import { BookUser, CheckCircle2, Copy, Mail, MessageSquare, UserPlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { auth } from '@/lib/firebase'
import { StepHeading } from '@/components/onboarding/step-heading'
import { formatUSPhoneDisplay } from '@/lib/phone'

interface TabUpContacts {
  phone: string | null
  email: string | null
}

async function fetchContacts(): Promise<TabUpContacts> {
  const token = await auth.currentUser?.getIdToken()
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : undefined

  const [phoneRes, emailRes] = await Promise.all([
    authHeaders
      ? fetch('/api/settings/twilio-config', { headers: authHeaders })
      : Promise.resolve(null),
    authHeaders
      ? fetch('/api/settings/inbound-email', { headers: authHeaders })
      : Promise.resolve(null),
  ])

  const phone = phoneRes?.ok ? ((await phoneRes.json()).phoneNumber as string | null) : null
  let email = emailRes?.ok ? ((await emailRes.json()).email as string | null) : null

  if (!email && authHeaders) {
    const created = await fetch('/api/settings/inbound-email', {
      method: 'POST',
      headers: authHeaders,
    })
    if (created.ok) email = ((await created.json()).email as string | null) ?? null
  }

  return { phone: phone || null, email: email || null }
}

function downloadVCard({ phone, email }: TabUpContacts) {
  const lines = ['BEGIN:VCARD', 'VERSION:3.0', 'FN:Tab Up', 'N:Tab Up;;;;']
  if (phone) lines.push(`TEL;TYPE=CELL:${phone}`)
  if (email) lines.push(`EMAIL:${email}`)
  lines.push('END:VCARD')

  const url = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/vcard' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'TabUp.vcf'
  link.click()
  URL.revokeObjectURL(url)
}

function CopyRow({
  icon: Icon,
  label,
  value,
  copied,
  onCopy,
}: {
  icon: typeof Mail
  label: string
  value: string
  copied: boolean
  onCopy: () => void
}) {
  return (
    <button
      type="button"
      onClick={onCopy}
      className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className="truncate text-sm font-medium tabular-nums">{value}</span>
      </span>
      {copied ? (
        <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden="true" />
      ) : (
        <Copy className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      )}
      <span className="sr-only">{copied ? 'Copied' : `Copy ${label.toLowerCase()}`}</span>
    </button>
  )
}

export function ContactsStep() {
  const { data, isLoading } = useSWR('onboarding-contacts', fetchContacts, {
    revalidateOnFocus: false,
  })
  const [copied, setCopied] = useState<'phone' | 'email' | null>(null)

  const copy = (kind: 'phone' | 'email', value: string) => {
    navigator.clipboard.writeText(value)
    setCopied(kind)
    setTimeout(() => setCopied(null), 2000)
  }

  const hasContacts = Boolean(data?.phone || data?.email)

  return (
    <div className="flex w-full flex-col gap-6">
      <StepHeading
        icon={BookUser}
        title="Save Tab Up to your contacts"
        description="Text or forward expenses directly to Tab Up."
      />

      <div className="overflow-hidden rounded-2xl border divide-y">
        {isLoading ? (
          <>
            {[0, 1].map((row) => (
              <div key={row} className="flex items-center gap-3 px-4 py-3.5" aria-hidden="true">
                <div className="size-9 rounded-full bg-muted motion-safe:animate-pulse" />
                <div className="h-4 flex-1 rounded bg-muted motion-safe:animate-pulse" />
              </div>
            ))}
          </>
        ) : (
          <>
            {data?.phone && (
              <CopyRow
                icon={MessageSquare}
                label="Text receipts to"
                value={formatUSPhoneDisplay(data.phone)}
                copied={copied === 'phone'}
                onCopy={() => copy('phone', data.phone as string)}
              />
            )}
            {data?.email && (
              <CopyRow
                icon={Mail}
                label="Forward emails to"
                value={data.email}
                copied={copied === 'email'}
                onCopy={() => copy('email', data.email as string)}
              />
            )}
            {!hasContacts && (
              <p className="px-4 py-3.5 text-sm text-muted-foreground">
                Your Tab Up contact details will be available in Settings.
              </p>
            )}
          </>
        )}
      </div>

      {data && hasContacts && (
        <Button type="button" variant="outline" onClick={() => downloadVCard(data)} className="w-full rounded-full">
          <UserPlus aria-hidden="true" />
          Add to Contacts
        </Button>
      )}
    </div>
  )
}
