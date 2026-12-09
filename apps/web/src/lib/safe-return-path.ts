/** In-app path only. Rejects protocol-relative and off-site values. */
export function safeReturnPath(value: string | null | undefined, fallback = '/'): string {
  if (value == null) return fallback
  const path = value.trim()
  if (
    !path.startsWith('/') ||
    path.startsWith('//') ||
    path.includes('\\') ||
    path.includes('://') ||
    /[\u0000-\u001F\u007F]/.test(path)
  ) {
    return fallback
  }
  return path
}

/** Login URL that returns the visitor to an in-app page after sign-in. */
export function loginPathFor(returnTo: string): string {
  const path = safeReturnPath(returnTo)
  if (path === '/' || path.startsWith('/auth/')) return '/auth/login'
  return `/auth/login?redirect=${encodeURIComponent(path)}`
}
