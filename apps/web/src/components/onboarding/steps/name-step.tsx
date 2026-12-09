import { UserRound } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { StepHeading } from "@/components/onboarding/step-heading"

interface NameStepProps {
  fullName: string
  onChange: (value: string) => void
  disabled: boolean
}

export function NameStep({ fullName, onChange, disabled }: NameStepProps) {
  return (
    <div className="flex w-full flex-col gap-6">
      <StepHeading icon={UserRound} title="What's your name?" />
      <div className="flex flex-col gap-2">
        <Label htmlFor="full-name" className="sr-only">
          Full name
        </Label>
        <Input
          id="full-name"
          autoFocus
          autoComplete="name"
          placeholder="First and last name"
          value={fullName}
          onChange={(e) => onChange(e.target.value)}
          maxLength={101}
          disabled={disabled}
          required
          className="h-11 rounded-xl text-center text-base md:text-base"
        />
      </div>
    </div>
  )
}
