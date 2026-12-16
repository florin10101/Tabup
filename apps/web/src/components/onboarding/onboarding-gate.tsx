import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { onAuthStateChanged } from 'firebase/auth'
import { Spinner } from '@/components/ui/spinner'
import { auth } from '@/lib/firebase'
import { useProfile } from '@/lib/onboarding/use-profile'
import {
  isOnboardingCachedComplete,
  markOnboardingComplete,
} from '@/lib/onboarding/completed-cache'

function isExemptPath(path: string | null) {
  return !!path && (
    path.startsWith('/welcome') ||
    path.startsWith('/auth') ||
    path.startsWith('/onboarding') ||
    path.startsWith('/admin') ||
    path.startsWith('/terms') ||
    path.startsWith('/privacy')
  )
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

/**
 * Sends signed-in users who haven't finished onboarding to /onboarding before
 * any other screen renders. Signed-out visitors pass through untouched; public
 * pages (welcome/auth) and each app page handle their own unauthenticated flow.
 */
export function OnboardingGate({ children }: { children: React.ReactNode }) {
  const location = useLocation()
  const navigate = useNavigate()
  const pathname = location.pathname

  const isExempt = isExemptPath(pathname)

  const [session, setSession] = useState<{
    path: string | null
    hasSession: boolean
    cachedComplete: boolean
    token: string | null
  }>({ path: null, hasSession: false, cachedComplete: false, token: null })

  useEffect(() => {
    let cancelled = false
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (cancelled) return
      if (!user) {
        setSession({ path: pathname, hasSession: false, cachedComplete: false, token: null })
        return
      }
      const token = await user.getIdToken()
      if (cancelled) return
      setSession({
        path: pathname,
        hasSession: true,
        cachedComplete: isOnboardingCachedComplete(token),
        token,
      })
    })
    return () => {
      cancelled = true
      unsub()
    }
  }, [pathname])

  const carriesOverSession =
    session.path !== null && session.hasSession && !isExempt && !isExemptPath(session.path)
  const sessionChecked = session.path === pathname || carriesOverSession
  const hasSession = sessionChecked && session.hasSession
  const cachedComplete = sessionChecked && session.cachedComplete

  const { profile, error } = useProfile(!isExempt && hasSession)
  const needsOnboarding = !!profile && !profile.onboardingCompleted

  useEffect(() => {
    if (isExempt || !profile) return
    if (profile.onboardingCompleted) {
      markOnboardingComplete(session.token)
      return
    }
    const next = pathname && pathname !== '/' ? `?next=${encodeURIComponent(pathname)}` : ''
    navigate(`/onboarding${next}`, { replace: true })
  }, [isExempt, profile, pathname, navigate, session.token])

  if (isExempt) return <>{children}</>
  if (!sessionChecked) return <FullScreenSpinner />
  if (!hasSession) return <>{children}</>
  if (needsOnboarding) return <FullScreenSpinner />
  if (cachedComplete || profile || error) return <>{children}</>
  return <FullScreenSpinner />
}
