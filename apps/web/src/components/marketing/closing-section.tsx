import { Link } from 'react-router-dom'
import { ArrowRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Reveal } from "@/components/marketing/reveal"

export function ClosingSection() {
  return (
    <section aria-labelledby="closing-title" className="relative isolate overflow-hidden">
      <div className="mx-auto w-full max-w-6xl px-5 pb-8 pt-16 sm:px-8 sm:pb-10 sm:pt-20">
        <Reveal>
          <div className="flex flex-col items-center gap-6 rounded-3xl bg-primary px-6 py-14 text-center text-primary-foreground sm:px-12 sm:py-20">
            <span className="flex size-16 items-center justify-center rounded-2xl bg-primary-foreground">
              <img
                src="/tabup-logo.svg"
                alt=""
                draggable={false}
                className="pointer-events-none size-10 select-none [-webkit-touch-callout:none] dark:invert"
              />
            </span>
            <h2 id="closing-title" className="max-w-2xl text-balance text-3xl font-semibold tracking-tight sm:text-5xl">
              Stop chasing receipts. Try Tab Up.
            </h2>
            <p className="max-w-lg text-pretty text-base text-primary-foreground/70">
              Create your account in under a minute and file your first expense today.
            </p>
            <Button
              asChild
              size="lg"
              variant="secondary"
              className="h-12 rounded-full px-7 text-base"
            >
              <Link to="/auth/sign-up">
                Get started
                <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </Reveal>
      </div>
    </section>
  )
}

export function MarketingFooter() {
  return (
    <footer>
      <div className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-4 px-5 py-8 pb-[max(2rem,env(safe-area-inset-bottom))] text-sm text-muted-foreground sm:flex-row sm:px-8">
        <span>&copy; 2026 Tab Up Technologies LLC</span>
        <nav aria-label="Footer" className="flex items-center gap-5">
          <Link to="/terms" className="transition-colors hover:text-foreground">
            Terms of Service
          </Link>
          <Link to="/privacy" className="transition-colors hover:text-foreground">
            Privacy Policy
          </Link>
        </nav>
      </div>
    </footer>
  )
}
