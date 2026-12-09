import { Suspense, useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { onAuthStateChanged, type User } from 'firebase/auth'
import { Spinner } from '@/components/ui/spinner'
import { OnboardingFlow } from '@/components/onboarding/onboarding-flow'
import { auth } from '@/lib/firebase'
import { useProfile } from '@/lib/onboarding/use-profile'

function safeNextPath(value: string | null): string {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : '/'
}

function FullScreenSpinner() {
  return (
    <main className="flex h-dvh items-center justify-center bg-background">
      <Spinner className="size-8" />
    </main>
  )
}

function OnboardingContent() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const next = safeNextPath(searchParams.get('next'))

  const [user, setUser] = useState<User | null | undefined>(undefined)
  const { profile, error: profileError } = useProfile(user !== undefined && user !== null)

  useEffect(() => {
    return onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser)
    })
  }, [])

  useEffect(() => {
    if (user === null) navigate('/auth/login', { replace: true })
  }, [user, navigate])

  useEffect(() => {
    if (profile?.onboardingCompleted) navigate(next, { replace: true })
  }, [profile?.onboardingCompleted, next, navigate])

  if (user === undefined || !user || (!profile && !profileError) || profile?.onboardingCompleted) {
    return <FullScreenSpinner />
  }

  const fallbackProfile = profile ?? {
    phoneNumber: null,
    firstName: null,
    lastName: null,
    email: user.email,
    onboardingCompleted: false,
  }

  return (
    <OnboardingFlow
      key={user.uid}
      profile={fallbackProfile}
      email={user.email || ''}
      next={next}
      initialPlanId={searchParams.get('plan')}
    />
  )
}

export default function OnboardingPage() {
  return (
    <Suspense fallback={<FullScreenSpinner />}>
      <OnboardingContent />
    </Suspense>
  )
}
