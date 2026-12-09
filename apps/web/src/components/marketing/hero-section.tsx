import { Link } from 'react-router-dom'
import { ArrowRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ReceiptStack } from "@/components/onboarding/steps/welcome-step"

export function HeroSection() {
  return (
    <section className="relative isolate overflow-hidden">
      <div className="mx-auto flex w-full max-w-6xl flex-col items-center gap-10 px-5 pb-12 pt-20 text-center sm:px-8 sm:pb-16 sm:pt-32">
        <div className="origin-bottom scale-110 py-3 sm:scale-125">
          <ReceiptStack />
        </div>

        <div className="flex max-w-3xl flex-col items-center gap-5">
          <h1 className="text-balance text-4xl font-semibold tracking-tight sm:text-6xl">
            Every expense filed the moment it happens.
          </h1>
          <p className="max-w-xl text-pretty text-base text-muted-foreground sm:text-lg">
            Snap a photo, forward an email, or send a text and Tab Up files it for you. Then let Signals keep watch
            and ask your Assistant anything about your spending.
          </p>
        </div>

        <div className="flex w-full flex-col items-center justify-center gap-3 sm:w-auto sm:flex-row">
          <Button asChild size="lg" className="h-12 w-full rounded-full px-7 text-base sm:w-auto">
            <Link to="/auth/sign-up">
              Get started
              <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
          <Button asChild size="lg" variant="outline" className="h-12 w-full rounded-full px-7 text-base sm:w-auto">
            <a href="#capture">How it works</a>
          </Button>
        </div>
      </div>
    </section>
  )
}
