import { useEffect, useState } from 'react'
import { onAuthStateChanged } from 'firebase/auth'
import HomePage from '@/app/page'
import WelcomePage from '@/app/welcome/page'
import { Spinner } from '@/components/ui/spinner'
import { auth } from '@/lib/firebase'

/**
 * tabup.co `/`: marketing for signed-out visitors, app home when signed in.
 * Logout still navigates to `/auth/login` from sign-out call sites.
 */
export default function RootEntry() {
  const [authState, setAuthState] = useState<'loading' | 'authed' | 'anon'>('loading')

  useEffect(() => {
    return onAuthStateChanged(auth, (user) => {
      setAuthState(user ? 'authed' : 'anon')
    })
  }, [])

  if (authState === 'loading') {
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

  if (authState === 'anon') {
    return <WelcomePage skipAuthRedirect />
  }

  return <HomePage />
}
