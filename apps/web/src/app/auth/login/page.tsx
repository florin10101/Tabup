import { onAuthStateChanged, signInWithEmailAndPassword } from "firebase/auth";
import { auth } from '@/lib/firebase';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Suspense, useEffect, useState } from 'react'
import { Link } from "react-router-dom";
import { AuthLoading, AuthShell } from '@/components/auth/auth-shell'
import { GoogleSignInButton } from '@/components/google-sign-in-button'
import { getFirebaseAuthErrorMessage } from '@/lib/firebase-auth-errors'
import { logSuccessfulLogin } from '@/lib/login-activity'
import { safeReturnPath } from '@/lib/safe-return-path'

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function continueAfterSignIn(path: string) {
  // Fresh sign-in counts as activity so the 7-day idle timer cannot fire on a
  // stale sb-last-activity value left from a previous session.
  try {
    localStorage.setItem('sb-last-activity', Date.now().toString())
  } catch {
    // ignore quota / private-mode failures
  }
  window.location.replace(path || '/')
}

export default function LoginPage() {
  return (
    <Suspense fallback={<AuthLoading />}>
      <LoginContent />
    </Suspense>
  )
}

function LoginContent() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [searchParams] = useSearchParams()
  const redirectUrl = safeReturnPath(searchParams.get('redirect'), '')

  useEffect(() => {
    let isFirst = true
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (!isFirst) return
      isFirst = false
      // Already signed in (e.g. returned here after a transient API blip) — enter the app.
      if (user) continueAfterSignIn(redirectUrl || '/')
    })
    return () => unsubscribe()
  }, [redirectUrl])

  const forgotPasswordParams = new URLSearchParams()
  const trimmedEmailForReset = email.trim()
  if (trimmedEmailForReset) forgotPasswordParams.set('email', trimmedEmailForReset)
  if (redirectUrl) forgotPasswordParams.set('redirect', redirectUrl)
  const forgotPasswordQuery = forgotPasswordParams.toString()
  const forgotPasswordHref = forgotPasswordQuery
    ? `/auth/forgot-password?${forgotPasswordQuery}`
    : '/auth/forgot-password'

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsLoading(true)
    setError(null)

    const trimmedEmail = email.trim()
    if (!EMAIL_REGEX.test(trimmedEmail)) {
      setError('Error: Please enter a valid email address.')
      setIsLoading(false)
      return
    }

    try {
      const credential = await signInWithEmailAndPassword(auth, trimmedEmail, password)
      await logSuccessfulLogin(credential.user, 'web')
      continueAfterSignIn(redirectUrl)
    } catch (err: unknown) {
      setError(getFirebaseAuthErrorMessage(err, 'sign-in'))
      setIsLoading(false)
    }
  }

  return (
    <AuthShell
      title="Tab Up"
      mobileTitle="Welcome back"
      description="Sign in to your account to continue"
      footer={
        <>
          <div className="text-center text-sm text-muted-foreground">
            Don&apos;t have an account?{' '}
            <Link to={redirectUrl ? `/auth/sign-up?redirect=${encodeURIComponent(redirectUrl)}` : '/auth/sign-up'} className="underline hover:text-primary">
              Sign up
            </Link>
          </div>
          <p className="text-center text-xs text-muted-foreground text-balance">
            By creating an account, you agree to our{' '}
            <Link to="/terms" className="underline hover:text-primary">Terms and Conditions</Link>
            {' '}and{' '}
            <Link to="/privacy" className="underline hover:text-primary">Privacy Policy</Link>
          </p>
        </>
      }
    >
      <form onSubmit={handleSignIn} className="flex flex-col gap-4">
        <div className="flex flex-col gap-2" suppressHydrationWarning>
          <label htmlFor="email" className="text-sm font-medium">
            Email
          </label>
          <Input
            id="email"
            type="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={isLoading}
            required
          />
        </div>

        <div className="flex flex-col gap-2" suppressHydrationWarning>
          <label htmlFor="password" className="text-sm font-medium">
            Password
          </label>
          <PasswordInput
            id="password"
            placeholder="••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={isLoading}
            required
          />
          <Link
            to={forgotPasswordHref}
            className="self-end text-sm text-muted-foreground underline hover:text-primary"
          >
            Forgot password?
          </Link>
        </div>

        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <Button type="submit" className="w-full" disabled={isLoading}>
          {isLoading ? 'Signing in...' : 'Sign in'}
        </Button>
      </form>

      <GoogleSignInButton
        disabled={isLoading}
        onError={setError}
        onSuccess={async (user) => {
          await logSuccessfulLogin(user, 'web')
          continueAfterSignIn(redirectUrl)
        }}
      />
    </AuthShell>
  )
}
