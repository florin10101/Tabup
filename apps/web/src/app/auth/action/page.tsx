import { confirmPasswordReset, validatePassword, verifyPasswordResetCode } from "firebase/auth";
import { auth } from '@/lib/firebase';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button'
import { PasswordInput } from '@/components/ui/password-input'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Suspense, useEffect, useState } from 'react'
import { Link } from "react-router-dom";
import { useNavigate } from "react-router-dom";
import { AuthLoading, AuthShell } from '@/components/auth/auth-shell'
import { getFirebaseAuthErrorMessage } from '@/lib/firebase-auth-errors'

// Firebase Console → Authentication → Templates → Password reset must use
// this page as the custom action URL so reset links open here.

const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{8,}$/

type Status = 'verifying' | 'ready' | 'invalid' | 'success'

function loginPathFromContinueUrl(continueUrl: string | null): string {
  if (!continueUrl) return '/auth/login'
  try {
    const parsed = new URL(continueUrl)
    if (parsed.origin !== window.location.origin) return '/auth/login'
    if (parsed.pathname !== '/auth/login') return '/auth/login'
    return `${parsed.pathname}${parsed.search}`
  } catch {
    return '/auth/login'
  }
}

export default function AuthActionPage() {
  return (
    <Suspense fallback={<AuthLoading />}>
      <AuthActionContent />
    </Suspense>
  )
}

function AuthActionContent() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const mode = searchParams.get('mode')
  const actionCode = searchParams.get('oobCode')
  const loginPath = loginPathFromContinueUrl(searchParams.get('continueUrl'))

  const [status, setStatus] = useState<Status>('verifying')
  const [email, setEmail] = useState('')
  const [linkError, setLinkError] = useState<string | null>(null)
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (mode !== 'resetPassword' || !actionCode) {
      setLinkError('This reset link is invalid. Request a new one from the sign-in page.')
      setStatus('invalid')
      return
    }

    let cancelled = false
    setStatus('verifying')
    verifyPasswordResetCode(auth, actionCode)
      .then((accountEmail) => {
        if (cancelled) return
        setEmail(accountEmail)
        setStatus('ready')
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setLinkError(getFirebaseAuthErrorMessage(err, 'confirm-reset'))
        setStatus('invalid')
      })

    return () => {
      cancelled = true
    }
  }, [mode, actionCode])

  useEffect(() => {
    if (status !== 'success') return
    const timer = window.setTimeout(() => navigate(loginPath), 2000)
    return () => window.clearTimeout(timer)
  }, [status, loginPath, navigate])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!actionCode || isLoading) return

    setError(null)

    if (!PASSWORD_REGEX.test(password)) {
      setError(
        'Error: Password must be at least 8 characters and include uppercase, lowercase, a number, and a special character.'
      )
      return
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match')
      return
    }

    setIsLoading(true)
    try {
      const passwordStatus = await validatePassword(auth, password)
      if (!passwordStatus.isValid) {
        setError('Error: Password does not meet the required security policy.')
        return
      }

      await confirmPasswordReset(auth, actionCode, password)
      setPassword('')
      setConfirmPassword('')
      setStatus('success')
    } catch (err: unknown) {
      setError(getFirebaseAuthErrorMessage(err, 'confirm-reset'))
    } finally {
      setIsLoading(false)
    }
  }

  if (status === 'verifying') {
    return <AuthLoading />
  }

  if (status === 'invalid') {
    return (
      <AuthShell
        title="Reset link unavailable"
        description="This link can't be used to reset your password."
      >
        {linkError && (
          <Alert variant="destructive">
            <AlertDescription>{linkError}</AlertDescription>
          </Alert>
        )}
        <Button asChild className="w-full">
          <Link to="/auth/forgot-password">Request a new link</Link>
        </Button>
        <div className="text-center text-sm text-muted-foreground">
          <Link to="/auth/login" className="underline hover:text-primary">
            Back to sign in
          </Link>
        </div>
      </AuthShell>
    )
  }

  if (status === 'success') {
    return (
      <AuthShell
        title="Password updated"
        description="Your password has been changed. Taking you to sign in..."
      >
        <Button asChild className="w-full">
          <Link to={loginPath}>Sign in</Link>
        </Button>
      </AuthShell>
    )
  }

  return (
    <AuthShell
      title="Choose a new password"
      description={email ? `Set a new password for ${email}.` : 'Set a new password for your account.'}
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <label htmlFor="password" className="text-sm font-medium">
            New password
          </label>
          <PasswordInput
            id="password"
            placeholder="Min. 8 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={isLoading}
            minLength={8}
            autoComplete="new-password"
            required
          />
          <p className="text-xs text-muted-foreground">
            Use 8+ characters with uppercase, lowercase, a number, and a special character.
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor="confirmPassword" className="text-sm font-medium">
            Confirm password
          </label>
          <PasswordInput
            id="confirmPassword"
            placeholder="Re-enter password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            disabled={isLoading}
            minLength={8}
            autoComplete="new-password"
            required
          />
        </div>

        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <Button type="submit" className="w-full" disabled={isLoading}>
          {isLoading ? 'Saving password...' : 'Save password'}
        </Button>
      </form>
    </AuthShell>
  )
}
