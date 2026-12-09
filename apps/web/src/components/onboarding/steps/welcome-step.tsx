import { Camera, MessageSquareText, Radar } from "lucide-react"
import type { LucideIcon } from "lucide-react"

interface ReceiptCardProps {
  className: string
  delay: number
}

function ReceiptCard({ className, delay }: ReceiptCardProps) {
  return (
    <div
      style={{ animationDelay: `${delay}ms`, animationFillMode: "backwards" }}
      className={`absolute bottom-0 flex h-24 w-[4.5rem] flex-col gap-1.5 rounded-xl border bg-background p-3 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4 motion-safe:duration-700 ${className}`}
    >
      <span className="h-1 w-8 rounded-full bg-foreground/40" />
      <span className="h-1 w-full rounded-full bg-muted-foreground/25" />
      <span className="h-1 w-full rounded-full bg-muted-foreground/25" />
      <span className="h-1 w-6 rounded-full bg-muted-foreground/25" />
      <span className="mt-auto h-1.5 w-7 self-end rounded-full bg-primary" />
    </div>
  )
}

export function ReceiptStack() {
  return (
    <div className="relative h-32 w-48" aria-hidden="true">
      <ReceiptCard className="left-2 -rotate-12" delay={150} />
      <ReceiptCard className="right-2 rotate-12" delay={250} />
      <div
        style={{ animationFillMode: "backwards" }}
        className="absolute bottom-0 left-1/2 flex size-28 -translate-x-1/2 items-center justify-center rounded-3xl border bg-background motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-90 motion-safe:duration-500"
      >
        <img
          src="/tabup-logo.svg"
          alt=""
          draggable={false}
          className="pointer-events-none size-16 select-none [-webkit-touch-callout:none] dark:invert"
        />
      </div>
    </div>
  )
}

interface HighlightProps {
  icon: LucideIcon
  title: string
  description: string
  delay: number
}

function Highlight({ icon: Icon, title, description, delay }: HighlightProps) {
  return (
    <li
      style={{ animationDelay: `${delay}ms`, animationFillMode: "backwards" }}
      className="flex items-center gap-3 rounded-2xl border p-3.5 text-left motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-3 motion-safe:duration-500"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-sm font-medium">{title}</span>
        <span className="text-pretty text-xs text-muted-foreground">{description}</span>
      </div>
    </li>
  )
}

export function WelcomeStep() {
  return (
    <div className="flex w-full flex-col items-center gap-8 text-center">
      <ReceiptStack />
      <div className="flex flex-col items-center gap-2">
        <h1 className="text-balance text-3xl font-semibold tracking-tight">Welcome to Tab Up</h1>
        <p className="text-pretty text-sm text-muted-foreground">
          Here&apos;s a quick look at how it works.
        </p>
      </div>
      <ul className="flex w-full flex-col gap-4">
        <Highlight
          icon={Camera}
          title="Capture any expense"
          description="Snap a photo, upload a PDF, forward an email, or send a text, and Tab Up files it for you."
          delay={400}
        />
        <Highlight
          icon={Radar}
          title="Monitor spending with Signals"
          description="Monitor budgets, return window reminders, and spending trends."
          delay={480}
        />
        <Highlight
          icon={MessageSquareText}
          title="Meet your Assistant"
          description="Look up past purchases, add expenses, and analyze spending by text or in the app."
          delay={560}
        />
      </ul>
    </div>
  )
}
