import { useState } from 'react'
import { Check, ChevronDown, ChevronRight, Loader2 } from 'lucide-react'

export interface ToolStep {
  id: string
  label: string
  done: boolean
  failed?: boolean
}

export function AssistantToolStatus({ steps }: { steps: ToolStep[] }) {
  const [open, setOpen] = useState(false)

  if (steps.length === 0) return null

  const active = steps.find((step) => !step.done)

  if (active) {
    return (
      <div className="flex flex-col gap-1.5">
        {steps.map((step) => (
          <div key={step.id} className="flex items-center gap-2 text-xs text-muted-foreground">
            {step.done ? (
              <Check className="size-3.5 shrink-0 text-muted-foreground/70" />
            ) : (
              <Loader2 className="size-3.5 shrink-0 animate-spin" />
            )}
            <span className={step.done ? 'opacity-60' : ''}>{step.label}</span>
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex w-fit items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
        aria-expanded={open}
      >
        {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
        {steps.length} step{steps.length === 1 ? '' : 's'}
      </button>
      {open && (
        <div className="flex flex-col gap-1 border-l border-border pl-3">
          {steps.map((step) => (
            <span
              key={step.id}
              className={`text-xs ${step.failed ? 'text-destructive' : 'text-muted-foreground'}`}
            >
              {step.label}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
