"use client"

import { useState } from "react"
import useSWR from "swr"
import { Check, Copy, UserPlus } from "lucide-react"
import { toast } from "sonner"
import { auth } from "@/lib/firebase"
import { downloadTabUpVCard } from "@/lib/tab-up-vcard"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog"

interface ForwardingDetails {
  email: string | null
  phone: string | null
}

function formatPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "")
  const tenDigits = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits
  if (tenDigits.length !== 10) return phone
  return `+1 (${tenDigits.slice(0, 3)}) ${tenDigits.slice(3, 6)}-${tenDigits.slice(6)}`
}

async function fetchForwardingDetails(): Promise<ForwardingDetails> {
  const token = await auth.currentUser?.getIdToken()
  if (!token) throw new Error("Not signed in")
  const headers = { Authorization: `Bearer ${token}` }
  const [emailResponse, phoneResponse] = await Promise.all([
    fetch("/api/settings/inbound-email", { headers }),
    fetch("/api/settings/twilio-config", { headers }),
  ])
  if (!emailResponse.ok) throw new Error("Failed to load forwarding email")

  let email = (await emailResponse.json()).email as string | null
  if (!email) {
    const created = await fetch("/api/settings/inbound-email", { method: "POST", headers })
    if (!created.ok) throw new Error("Failed to create forwarding email")
    email = (await created.json()).email ?? null
  }

  const phone = phoneResponse.ok ? ((await phoneResponse.json()).phoneNumber as string | null) : null
  return { email, phone }
}

function CopyRow({
  label,
  value,
  copyValue,
  hint,
}: {
  label: string
  value: string
  copyValue: string
  hint?: string
}) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(copyValue)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.error("Couldn't copy to clipboard")
    }
  }

  return (
    <div className="grid gap-1.5">
      <span className="text-sm text-muted-foreground">{label}</span>
      <button
        type="button"
        onClick={copy}
        aria-label={`Copy ${label.toLowerCase()}`}
        className="flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="min-w-0 truncate font-mono text-sm">{value}</span>
        {copied ? (
          <Check className="size-4 shrink-0 text-success" aria-hidden="true" />
        ) : (
          <Copy className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        )}
      </button>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

export function ForwardingDetailsDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { data, error, isLoading } = useSWR<ForwardingDetails>(
    open ? "home-forwarding-details" : null,
    fetchForwardingDetails,
    { revalidateOnFocus: false },
  )

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent>
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Forwarding Details</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            Forward emails or text photos to these and they&apos;ll show up in your account automatically.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <ResponsiveDialogBody>
          {isLoading ? (
            <div className="flex items-center justify-center py-8">
              <Spinner className="size-5" />
            </div>
          ) : error || !data?.email ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              We couldn&apos;t load your forwarding details. Please try again in a moment.
            </p>
          ) : (
            <>
              <CopyRow
                label="Email expenses to"
                value={data.email}
                copyValue={data.email}
                hint="Always goes to your account. Works from any email address."
              />
              {data.phone && (
                <CopyRow label="Text expenses to" value={formatPhone(data.phone)} copyValue={data.phone} />
              )}
              <Button
                type="button"
                variant="outline"
                className="w-full rounded-full"
                onClick={() => downloadTabUpVCard({ phone: data.phone, email: data.email })}
              >
                <UserPlus className="size-4" aria-hidden="true" />
                Add to Contacts
              </Button>
            </>
          )}
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
