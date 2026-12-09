import useSWR from 'swr'
import { auth } from '@/lib/firebase'

export interface Profile {
  phoneNumber: string | null
  firstName: string | null
  lastName: string | null
  email: string | null
  onboardingCompleted: boolean
  smsOptIn?: boolean
}

export interface SaveProfileResult extends Profile {
  verificationSent?: boolean
  alreadyVerified?: boolean
}

const PROFILE_KEY = '/api/settings/profile'

async function authHeaders(): Promise<HeadersInit> {
  const token = await auth.currentUser?.getIdToken()
  if (!token) throw new Error('Not signed in')
  return { Authorization: `Bearer ${token}` }
}

async function request(init?: RequestInit): Promise<Response> {
  const headers = await authHeaders()
  return fetch(PROFILE_KEY, {
    ...init,
    headers: {
      ...headers,
      ...init?.headers,
    },
  })
}

async function fetchProfile(): Promise<Profile> {
  const response = await request()
  if (!response.ok) throw new Error(String(response.status))
  return response.json()
}

export async function saveProfile(
  body: Partial<{
    firstName: string
    lastName: string
    phoneNumber: string
    smsConsent: boolean
    completeOnboarding: boolean
  }>
): Promise<SaveProfileResult> {
  const response = await request({
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error || 'Something went wrong. Please try again.')
  return data
}

export async function verifyProfilePhone(phoneNumber: string, code: string): Promise<Profile> {
  const headers = await authHeaders()
  const response = await fetch('/api/settings/profile/verify', {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ phoneNumber, code }),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error || 'Failed to verify phone number')
  return data
}

export function useProfile(enabled = true) {
  const { data, error, isLoading, mutate } = useSWR<Profile>(
    enabled ? PROFILE_KEY : null,
    fetchProfile,
    { revalidateOnFocus: false }
  )
  return { profile: data, error, isLoading, mutate }
}
