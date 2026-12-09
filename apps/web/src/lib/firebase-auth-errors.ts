type AuthAction = 'sign-in' | 'sign-up' | 'reset' | 'confirm-reset' | 'update-password'

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  'auth/invalid-email': 'Please enter a valid email address.',
  'auth/email-already-in-use': 'Email already in use. Please sign in instead.',
  'auth/weak-password': 'Your password is too weak. Use at least 8 characters with uppercase, lowercase, a number, and a special character.',
  'auth/missing-password': 'Please enter your password.',
  'auth/invalid-credential': 'The email address or password is incorrect.',
  'auth/user-not-found': 'The email address or password is incorrect.',
  'auth/wrong-password': 'The email address or password is incorrect.',
  'auth/user-disabled': 'This account has been disabled. Please contact support.',
  'auth/expired-action-code': 'This reset link has expired. Request a new one.',
  'auth/invalid-action-code': 'This reset link is invalid or has already been used. Request a new one.',
  'auth/requires-recent-login': 'For security, sign out and sign back in, then try changing your password again.',
  'auth/too-many-requests': 'Too many attempts. Please wait a moment and try again.',
  'auth/network-request-failed': 'Unable to connect. Please check your internet connection and try again.',
  'auth/operation-not-allowed': 'Email and password authentication is currently unavailable. Please contact support.',
}

function getAuthErrorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined
  return typeof error.code === 'string' ? error.code : undefined
}

export function getFirebaseAuthErrorMessage(error: unknown, action: AuthAction): string {
  const code = getAuthErrorCode(error)
  const message = code ? AUTH_ERROR_MESSAGES[code] : undefined

  if (action === 'sign-up') {
    return `Error: ${message ?? "We couldn't create your account. Please try again."} Account is not created.`
  }

  if (action === 'reset') {
    return `Error: ${message ?? "We couldn't send a reset link. Please try again."}`
  }

  if (action === 'confirm-reset') {
    return `Error: ${message ?? "We couldn't reset your password. Please request a new link."}`
  }

  if (action === 'update-password') {
    return message ?? "We couldn't update your password. Please try again."
  }

  return `Error: ${message ?? "We couldn't sign you in. Please try again."}`
}
