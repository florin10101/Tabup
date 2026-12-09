import { useState } from 'react'
import { toast } from 'sonner'
import { Check, Copy } from 'lucide-react'

interface ForwardToRowProps {
  label: string
  value: string
  copyValue: string
  description?: string
}

export function ForwardToRow({ label, value, copyValue, description }: ForwardToRowProps) {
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
      <div className="rounded-lg border overflow-hidden">
        <button
          type="button"
          onClick={copy}
          aria-label={`${label}: ${value}. Copy to clipboard`}
          className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <span className="truncate font-mono text-sm">{value}</span>
          {copied ? (
            <Check className="size-4 shrink-0 text-success" aria-hidden="true" />
          ) : (
            <Copy className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          )}
        </button>
      </div>
      {description && <p className="text-xs text-muted-foreground">{description}</p>}
    </div>
  )
}
