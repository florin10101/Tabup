import { Mail } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { StepHeading } from "@/components/onboarding/step-heading"

interface EmailStepProps {
  email: string
  hasChanged: boolean
  onChange: (value: string) => void
  disabled: boolean
}

export function EmailStep({ email, hasChanged, onChange, disabled }: EmailStepProps) {
  return (
    <div className="flex w-full flex-col gap-6">
      <StepHeading
        icon={Mail}
        title="Your email"
        description="Keep this one or switch to another."
      />
      <div className="flex flex-col gap-2">
        <Label htmlFor="email" className="sr-only">
          Email address
        </Label>
        <Input
          id="email"
          type="email"
          inputMode="email"
          autoFocus
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="you@example.com"
          value={email}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          required
          className="h-11 rounded-xl text-center text-base md:text-base"
        />
        <p
          className="min-h-5 text-balance text-center text-xs text-muted-foreground"
          aria-live="polite"
        >
          {hasChanged ? "We'll email a link to confirm your new address." : ""}
        </p>
      </div>
    </div>
  )
}
