import { useSearchParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Link } from 'react-router-dom'
import { AlertCircle } from 'lucide-react'
import { AuthShell } from '@/components/auth/auth-shell'

const ERROR_MESSAGES: Record<string, string> = {
  could_not_authenticate: 'We could not authenticate your account. Please try again.',
  access_denied: 'Access was denied. Please try signing in again.',
  server_error: 'A server error occurred. Please try again later.',
}

export default function AuthErrorPage() {
  const [searchParams] = useSearchParams()
  const error = searchParams.get('error')
  const errorMessage = error
    ? ERROR_MESSAGES[error] || `Authentication error: ${error}`
    : 'An unspecified error occurred during authentication.'

  return (
    <AuthShell
      title="Authentication Error"
      description={errorMessage}
      icon={
        <div className="flex size-12 items-center justify-center rounded-full bg-destructive/10">
          <AlertCircle className="size-6 text-destructive" aria-hidden="true" />
        </div>
      }
    >
      <Button asChild className="w-full">
        <Link to="/auth/login">Try Again</Link>
      </Button>
    </AuthShell>
  )
}
