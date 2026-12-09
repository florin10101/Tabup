import { Link } from "react-router-dom"
import { Button } from "@/components/ui/button"
import { DotField } from "@/components/marketing/dot-field"
import { ReceiptStack } from "@/components/onboarding/steps/welcome-step"

interface EmptyInvitationProps {
  title: string
  description: string
  actionLabel: string
  onAction: () => void
  guideLabel: string
  guideHref: string
}

function EmptyInvitation({ title, description, actionLabel, onAction, guideLabel, guideHref }: EmptyInvitationProps) {
  return (
    <section className="relative isolate flex w-full flex-1 flex-col items-center justify-center gap-6 overflow-hidden rounded-[1.25rem] border border-border px-5 py-6 text-center md:flex-none md:justify-start md:gap-8 md:px-8 md:py-16">
      <DotField contained />
      <ReceiptStack />
      <div className="flex flex-col items-center gap-2">
        <h2 className="text-balance text-2xl font-semibold tracking-tight">{title}</h2>
        <p className="max-w-sm text-pretty text-sm text-muted-foreground">{description}</p>
      </div>
      <div className="flex w-full flex-col items-center gap-2">
        <Button type="button" size="lg" onClick={onAction}>
          {actionLabel}
        </Button>
        <Button asChild variant="ghost" size="lg" className="text-muted-foreground">
          <Link to={guideHref}>{guideLabel}</Link>
        </Button>
      </div>
    </section>
  )
}

interface EmptyExpensesCardsProps {
  onAddExpense: () => void
}

/** Invitation shown in the Activity view when the account has no expenses yet. */
export function EmptyExpensesCards({ onAddExpense }: EmptyExpensesCardsProps) {
  return (
    <EmptyInvitation
      title="Add your first expense"
      description="Snap a photo, upload a receipt, or enter it by hand. Tab Up reads the details and files it for you."
      actionLabel="Add expense"
      onAction={onAddExpense}
      guideLabel="Getting started guide"
      guideHref="/help/first-week-checklist"
    />
  )
}

interface EmptySignalsCardsProps {
  onAddSignal: () => void
}

/** Invitation shown in the Signals view when the account has no signals yet. */
export function EmptySignalsCards({ onAddSignal }: EmptySignalsCardsProps) {
  return (
    <EmptyInvitation
      title="Create your first signal"
      description="Track spending on anything over time, add a spend alert if you want one, or set a date reminder. Tab Up keeps watch so nothing slips by."
      actionLabel="Create signal"
      onAction={onAddSignal}
      guideLabel="How signals work"
      guideHref="/help/budget-alerts-and-trackers"
    />
  )
}
