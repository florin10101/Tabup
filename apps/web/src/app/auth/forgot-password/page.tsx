import { sendPasswordResetEmail } from "firebase/auth";
import { auth } from '@/lib/firebase';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Suspense, useState } from 'react'
import { Link } from "react-router-dom";
import { AuthLoading, AuthShell } from '@/components/auth/auth-shell'
import { getFirebaseAuthErrorMessage } from '@/lib/firebase-auth-errors'

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function authErrorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined
  return typeof error.code === 'string' ? error.code : undefined
}

async function sendResetEmail(email: string, continueUrl: string) {
  try {
    await sendPasswordResetEmail(auth, email, { url: continueUrl })
  } catch (error) {
    if (authErrorCode(error) !== 'auth/unauthorized-continue-uri') throw error
    await sendPasswordResetEmail(auth, email)
  }
}

export default function ForgotPasswordPage() {
  return (
    <Suspense fallback={<AuthLoading />}>
      <ForgotPasswordContent />
    </Suspense>
  )
}

function ForgotPasswordContent() {
  const [searchParams] = useSearchParams()
  const redirectUrl = searchParams.get('redirect')
  const [email, setEmail] = useState(searchParams.get('email') ?? '')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)

  const loginHref = redirectUrl
    ? `/auth/login?redirect=${encodeURIComponent(redirectUrl)}`
    : '/auth/login'

  const handleReset = async (e: React.FormEvent) => {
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
      await sendResetEmail(trimmedEmail, `${window.location.origin}${loginHref}`)
      setSent(true)
    } catch (err: unknown) {
      const code = typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string'
        ? err.code
        : undefined
      // Avoid confirming whether an account exists for this address.
      if (code === 'auth/user-not-found') {
        setSent(true)
      } else {
        setError(getFirebaseAuthErrorMessage(err, 'reset'))
      }
    } finally {
      setIsLoading(false)
    }
  }

  if (sent) {
    return (
      <AuthShell
        title="Check your email"
        description={`If an account exists for ${email.trim()}, we sent a link to reset your password.`}
      >
        <Button asChild className="w-full">
          <Link to={loginHref}>Back to sign in</Link>
        </Button>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      title="Reset password"
      description="Enter the email for your account and we'll send a reset link."
      footer={
        <div className="text-center text-sm text-muted-foreground">
          Remember your password?{' '}
          <Link to={loginHref} className="underline hover:text-primary">
            Sign in
          </Link>
        </div>
      }
    >
      <form onSubmit={handleReset} className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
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
            autoComplete="email"
            required
          />
        </div>

        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <Button type="submit" className="w-full" disabled={isLoading}>
          {isLoading ? 'Sending link...' : 'Send reset link'}
        </Button>
      </form>
    </AuthShell>
  )
}
