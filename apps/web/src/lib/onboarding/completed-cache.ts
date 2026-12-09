// A per-user "onboarding done" hint so returning users skip the loading screen
// while the profile revalidates in the background. The server stays the source of truth.

function userIdFromToken(token: string | null): string | null {
  if (!token) return null
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const parsed = JSON.parse(atob(payload))
    return (parsed.user_id ?? parsed.sub ?? null) as string | null
  } catch {
    return null
  }
}

function cacheKey(token: string | null): string | null {
  const userId = userIdFromToken(token)
  return userId ? `tabup-onboarded:${userId}` : null
}

export function isOnboardingCachedComplete(token: string | null): boolean {
  const key = cacheKey(token)
  return key ? localStorage.getItem(key) === '1' : false
}

export function markOnboardingComplete(token: string | null) {
  const key = cacheKey(token)
  if (key) localStorage.setItem(key, '1')
}
