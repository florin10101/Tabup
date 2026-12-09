import { Link } from 'react-router-dom'
import { Button } from "@/components/ui/button"
import { ThemeToggle } from "@/components/marketing/theme-toggle"
import { MobileMenu } from "@/components/marketing/mobile-menu"

const NAV_LINKS = [
  { href: "#capture", label: "Capture" },
  { href: "#signals", label: "Signals" },
  { href: "#assistant", label: "Assistant" },
  { href: "#pricing", label: "Pricing" },
]

export function MarketingHeader() {
  return (
    <>
    {/* Reserves the space the header used to take in the flow. The header itself is fixed, because sticky inside this page's scroll container shakes in Safari. */}
    <div aria-hidden="true" className="h-[calc(3.5rem+max(0.75rem,env(safe-area-inset-top)))]" />
    <header className="pointer-events-none fixed inset-x-0 top-0 z-30 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-5">
      <div className="pointer-events-auto mx-auto flex h-14 w-full max-w-4xl items-center justify-between gap-3 rounded-full border bg-background/80 py-2 pl-4 pr-2 shadow-lg shadow-black/5 backdrop-blur-md supports-[backdrop-filter]:bg-background/70">
        <Link to="/" aria-label="Tab Up" draggable={false} className="flex select-none items-center gap-2.5 rounded-full [-webkit-touch-callout:none] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <img src="/tabup-logo.svg" alt="" draggable={false} className="pointer-events-none size-7 dark:invert" />
          <span className="hidden text-base font-semibold tracking-tight sm:inline">Tab Up</span>
        </Link>

        {/* Section links are hidden for now. To bring them back on desktop, change "hidden" to "hidden md:flex". */}
        <nav aria-label="Sections" className="hidden items-center gap-1">
          {NAV_LINKS.map(({ href, label }) => (
            <a
              key={href}
              href={href}
              className="rounded-full px-3.5 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {label}
            </a>
          ))}
        </nav>

        <div className="sm:hidden">
          <MobileMenu />
        </div>
        <div className="hidden items-center gap-2 sm:flex">
          <ThemeToggle />
          <Button asChild variant="ghost" size="sm" className="h-9.5 min-h-0 rounded-full px-4">
            <Link to="/auth/login">Log in</Link>
          </Button>
          <Button asChild size="sm" className="h-9.5 min-h-0 rounded-full px-4">
            <Link to="/auth/sign-up">Get started</Link>
          </Button>
        </div>
      </div>
    </header>
    </>
  )
}
