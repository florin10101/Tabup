import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { onAuthStateChanged } from 'firebase/auth'
import { WelcomeThemeShell } from '@/components/marketing/welcome-theme'
import { DotField } from '@/components/marketing/dot-field'
import { MarketingHeader } from '@/components/marketing/marketing-header'
import { HeroSection } from '@/components/marketing/hero-section'
import { CaptureSection } from '@/components/marketing/capture-section'
import { SignalsSection } from '@/components/marketing/signals-section'
import { AssistantSection } from '@/components/marketing/assistant-section'
import { PricingSection } from '@/components/marketing/pricing-section'
import { ClosingSection, MarketingFooter } from '@/components/marketing/closing-section'
import { Spinner } from '@/components/ui/spinner'
import { auth } from '@/lib/firebase'
import {
  DEFAULT_WELCOME_THEME,
  WELCOME_THEME_COOKIE,
  parseWelcomeTheme,
  type WelcomeTheme,
} from '@/lib/welcome-theme'

function readWelcomeThemeCookie(): WelcomeTheme {
  if (typeof document === 'undefined') return DEFAULT_WELCOME_THEME
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${WELCOME_THEME_COOKIE}=(dark|light)`))
  return parseWelcomeTheme(match?.[1])
}

function FullScreenSpinner() {
  return (
    <div
      className="flex h-dvh w-full items-center justify-center bg-background"
      role="status"
      aria-label="Loading"
    >
      <Spinner className="size-8" />
    </div>
  )
}

function MarketingContent({ initialTheme }: { initialTheme: WelcomeTheme }) {
  return (
    <WelcomeThemeShell initialTheme={initialTheme}>
      <div className="relative isolate overflow-x-clip">
        <DotField />
        <MarketingHeader />
        <HeroSection />
        <CaptureSection />
        <SignalsSection />
        <AssistantSection />
        <PricingSection />
        <ClosingSection />
        <MarketingFooter />
      </div>
    </WelcomeThemeShell>
  )
}

/**
 * Public marketing homepage. Authenticated visitors are sent to the app home
 * unless `skipAuthRedirect` is set (used when `/` already gated on auth).
 */
export default function WelcomePage({ skipAuthRedirect = false }: { skipAuthRedirect?: boolean }) {
  const navigate = useNavigate()
  const [initialTheme] = useState(readWelcomeThemeCookie)
  const [authState, setAuthState] = useState<'loading' | 'authed' | 'anon'>(
    skipAuthRedirect ? 'anon' : 'loading',
  )

  useEffect(() => {
    if (skipAuthRedirect) return
    return onAuthStateChanged(auth, (user) => {
      if (user) {
        setAuthState('authed')
        navigate('/', { replace: true })
        return
      }
      setAuthState('anon')
    })
  }, [navigate, skipAuthRedirect])

  useEffect(() => {
    document.title = 'Tab Up: every expense filed the moment it happens'
    return () => {
      document.title = 'Tab Up'
    }
  }, [])

  if (!skipAuthRedirect && authState !== 'anon') {
    return <FullScreenSpinner />
  }

  return <MarketingContent initialTheme={initialTheme} />
}
