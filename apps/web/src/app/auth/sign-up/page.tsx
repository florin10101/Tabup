import { createUserWithEmailAndPassword, validatePassword } from "firebase/auth";
import { auth } from '@/lib/firebase';
import { useSearchParams } from 'react-router-dom';

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Suspense, useRef, useState } from 'react'
import { Link } from "react-router-dom";
import { useNavigate } from "react-router-dom";
import { AuthLoading, AuthShell } from '@/components/auth/auth-shell'
import { GoogleSignInButton } from '@/components/google-sign-in-button'
import { getFirebaseAuthErrorMessage } from '@/lib/firebase-auth-errors'

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{8,}$/

export default function SignUpPage() {
  return (
    <Suspense fallback={<AuthLoading />}>
      <SignUpContent />
    </Suspense>
  )
}

function SignUpContent() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)
  const submissionInProgress = useRef(false)
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const redirectUrl = searchParams.get('redirect')
  const planId = searchParams.get('plan')

  const onboardingPath = () => {
    const params = new URLSearchParams()
    if (redirectUrl && redirectUrl.startsWith('/') && !redirectUrl.startsWith('//')) {
      params.set('next', redirectUrl)
    }
    if (planId && /^[a-z][a-z0-9_]{1,31}$/.test(planId)) params.set('plan', planId)
    const query = params.toString()
    return query ? `/onboarding?${query}` : '/onboarding'
  }

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault()

    if (submissionInProgress.current) return

    setIsLoading(true)
    setError(null)

    const trimmedEmail = email.trim()
    if (!EMAIL_REGEX.test(trimmedEmail)) {
      setError('Error: Please enter a valid email address; account is not created.')
      setIsLoading(false)
      return
    }

    if (!PASSWORD_REGEX.test(password)) {
      setError(
        'Error: Password must be at least 8 characters and include uppercase, lowercase, a number, and a special character; account is not created.'
      )
      setIsLoading(false)
      return
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match')
      setIsLoading(false)
      return
    }

    submissionInProgress.current = true

    try {
      const passwordStatus = await validatePassword(auth, password)
      if (!passwordStatus.isValid) {
        setError(
          'Error: Password does not meet the required security policy; account is not created.'
        )
        return
      }

      await createUserWithEmailAndPassword(auth, trimmedEmail, password)
      setSuccess(true)
      setEmail('')
      setPassword('')
      setConfirmPassword('')
      // Already signed in after create - send new users into onboarding.
      setTimeout(() => {
        navigate(onboardingPath(), { replace: true })
      }, 1500)
    } catch (err: unknown) {
      setError(getFirebaseAuthErrorMessage(err, 'sign-up'))
    } finally {
      submissionInProgress.current = false
      setIsLoading(false)
    }
  }

  if (success) {
    return (
      <AuthShell
        title="Account Created!"
        description="Your account has been created successfully. Setting things up..."
        icon={
          <div className="flex size-12 items-center justify-center rounded-full bg-success/15">
            <svg className="size-6 text-success" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
          </div>
        }
      />
    )
  }

  return (
    <AuthShell
      title="Create Account"
      description="Sign up to get started with Tab Up"
      footer={
        <>
          <div className="text-center text-sm text-muted-foreground">
            Already have an account?{' '}
            <Link to={redirectUrl ? `/auth/login?redirect=${encodeURIComponent(redirectUrl)}` : '/auth/login'} className="underline hover:text-primary">
              Sign in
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
      <form onSubmit={handleSignUp} className="flex flex-col gap-4">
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
            autoComplete="email"
            required
          />
        </div>

        <div className="flex flex-col gap-2" suppressHydrationWarning>
          <label htmlFor="password" className="text-sm font-medium">
            Password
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

        <div className="flex flex-col gap-2" suppressHydrationWarning>
          <label htmlFor="confirmPassword" className="text-sm font-medium">
            Confirm Password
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
          {isLoading ? 'Creating account...' : 'Create account'}
        </Button>
      </form>

      <GoogleSignInButton
        disabled={isLoading}
        onError={setError}
        onSuccess={() => {
          navigate(onboardingPath(), { replace: true })
        }}
      />
    </AuthShell>
  )
}
