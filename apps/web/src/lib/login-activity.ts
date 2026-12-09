import type { User } from 'firebase/auth'

export async function logSuccessfulLogin(user: User, source: 'web' | 'admin'): Promise<void> {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 2500)
  try {
    const token = await user.getIdToken()
    const response = await fetch('/api/activity/login', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ source }),
      signal: controller.signal,
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
  } catch (error) {
    // Activity logging is best-effort and must not block a successful sign-in.
    console.warn('[activity] Login event was not recorded:', error)
  } finally {
    window.clearTimeout(timeout)
  }
}
