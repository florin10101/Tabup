import { cn } from "@/lib/utils"

export interface StepperStep {
  id: string
  label: string
}

export function Stepper({ steps, current }: { steps: StepperStep[]; current: number }) {
  return (
    <div>
      <p className="sr-only" aria-live="polite">
        Step {current + 1} of {steps.length}: {steps[current].label}
      </p>
      <ol className="flex items-center gap-1.5" aria-label="Onboarding progress">
        {steps.map((step, index) => {
          const isComplete = index < current
          const isCurrent = index === current
          return (
            <li key={step.id} aria-current={isCurrent ? "step" : undefined}>
              <span
                className={cn(
                  "block h-2 rounded-full transition-all duration-300 ease-out",
                  isCurrent && "w-6 bg-primary",
                  isComplete && "w-2 bg-primary/50",
                  !isComplete && !isCurrent && "w-2 bg-muted-foreground/25"
                )}
              />
              <span className="sr-only">
                {step.label}
                {isComplete ? " (completed)" : isCurrent ? " (current step)" : ""}
              </span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
