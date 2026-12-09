import { action, Action, thunk, Thunk } from 'easy-peasy'
import { auth } from '@/lib/firebase'

export interface UserProfile {
  uid: string
  email: string | null
  phoneNumber: string | null
  firstName: string | null
  lastName: string | null
  onboardingCompleted: boolean | null
  smsOptIn: boolean
}

export interface EmailAlias {
  id: string
  email: string
  created_at: string
}

export interface PhoneAlias {
  id: string
  phone_number: string
  verified: boolean
  created_at: string
}

export interface InboundEmailConfig {
  email: string | null
  isActive: boolean
  createdAt?: string
}

export interface ProfileAuthPayload {
  uid: string
  email: string | null
}

export type ProfileCorePatch = Partial<
  Pick<
    UserProfile,
    'email' | 'phoneNumber' | 'firstName' | 'lastName' | 'onboardingCompleted' | 'smsOptIn'
  >
>

export interface ProfilePageSnapshot {
  core: ProfileCorePatch
  emailAliases: EmailAlias[]
  phoneAliases: PhoneAlias[]
  inboundEmail: InboundEmailConfig | null
  twilioPhoneNumber: string | null
}

export type ProfileStatus = 'idle' | 'loading' | 'ready' | 'error'

async function authHeaders(): Promise<HeadersInit | null> {
  const user = auth.currentUser
  if (!user) return null
  const token = await user.getIdToken()
  if (!token) return null
  return { Authorization: `Bearer ${token}` }
}

async function fetchJson<T>(url: string, headers: HeadersInit): Promise<T | null> {
  try {
    const response = await fetch(url, { headers })
    if (!response.ok) return null
    return (await response.json()) as T
  } catch {
    return null
  }
}

export interface ProfileModel {
  data: UserProfile | null
  emailAliases: EmailAlias[]
  phoneAliases: PhoneAlias[]
  inboundEmail: InboundEmailConfig | null
  twilioPhoneNumber: string | null
  status: ProfileStatus
  error: string | null

  setFromAuth: Action<ProfileModel, ProfileAuthPayload | null>
  setPageData: Action<ProfileModel, ProfilePageSnapshot>
  patchCore: Action<ProfileModel, ProfileCorePatch>
  setEmail: Action<ProfileModel, string | null>
  setPhoneNumber: Action<ProfileModel, string | null>
  setInboundEmail: Action<ProfileModel, InboundEmailConfig | null>
  setTwilioPhoneNumber: Action<ProfileModel, string | null>
  setEmailAliases: Action<ProfileModel, EmailAlias[]>
  setPhoneAliases: Action<ProfileModel, PhoneAlias[]>
  addEmailAlias: Action<ProfileModel, EmailAlias>
  removeEmailAlias: Action<ProfileModel, string>
  addPhoneAlias: Action<ProfileModel, PhoneAlias>
  removePhoneAlias: Action<ProfileModel, string>
  setStatus: Action<ProfileModel, ProfileStatus>
  setError: Action<ProfileModel, string | null>
  clear: Action<ProfileModel>

  /** Loads all Profile-page data once (skips if already ready unless force). */
  load: Thunk<ProfileModel, { force?: boolean } | undefined>
}

const emptyUser = (payload: ProfileAuthPayload): UserProfile => ({
  uid: payload.uid,
  email: payload.email,
  phoneNumber: null,
  firstName: null,
  lastName: null,
  onboardingCompleted: null,
  smsOptIn: false,
})

const profileModel: ProfileModel = {
  data: null,
  emailAliases: [],
  phoneAliases: [],
  inboundEmail: null,
  twilioPhoneNumber: null,
  status: 'idle',
  error: null,

  setFromAuth: action((state, payload) => {
    if (!payload) {
      state.data = null
      state.emailAliases = []
      state.phoneAliases = []
      state.inboundEmail = null
      state.twilioPhoneNumber = null
      state.status = 'idle'
      state.error = null
      return
    }

    const sameUser = state.data?.uid === payload.uid
    if (sameUser && state.data) {
      state.data.email = payload.email
      return
    }

    state.data = emptyUser(payload)
    state.emailAliases = []
    state.phoneAliases = []
    state.inboundEmail = null
    state.twilioPhoneNumber = null
    state.status = 'idle'
    state.error = null
  }),

  setPageData: action((state, snapshot) => {
    if (!state.data) return
    state.data = {
      ...state.data,
      ...snapshot.core,
      smsOptIn: snapshot.core.smsOptIn ?? state.data.smsOptIn,
    }
    state.emailAliases = snapshot.emailAliases
    state.phoneAliases = snapshot.phoneAliases
    state.inboundEmail = snapshot.inboundEmail
    state.twilioPhoneNumber = snapshot.twilioPhoneNumber
    state.status = 'ready'
    state.error = null
  }),

  patchCore: action((state, patch) => {
    if (!state.data) return
    state.data = {
      ...state.data,
      ...patch,
      smsOptIn: patch.smsOptIn ?? state.data.smsOptIn,
    }
  }),

  setEmail: action((state, email) => {
    if (!state.data) return
    state.data.email = email
  }),

  setPhoneNumber: action((state, phoneNumber) => {
    if (!state.data) return
    state.data.phoneNumber = phoneNumber
  }),

  setInboundEmail: action((state, inboundEmail) => {
    state.inboundEmail = inboundEmail
  }),

  setTwilioPhoneNumber: action((state, twilioPhoneNumber) => {
    state.twilioPhoneNumber = twilioPhoneNumber
  }),

  setEmailAliases: action((state, emailAliases) => {
    state.emailAliases = emailAliases
  }),

  setPhoneAliases: action((state, phoneAliases) => {
    state.phoneAliases = phoneAliases
  }),

  addEmailAlias: action((state, alias) => {
    state.emailAliases = [alias, ...state.emailAliases.filter((a) => a.id !== alias.id)]
  }),

  removeEmailAlias: action((state, id) => {
    state.emailAliases = state.emailAliases.filter((a) => a.id !== id)
  }),

  addPhoneAlias: action((state, alias) => {
    state.phoneAliases = [...state.phoneAliases.filter((a) => a.id !== alias.id), alias]
  }),

  removePhoneAlias: action((state, id) => {
    state.phoneAliases = state.phoneAliases.filter((a) => a.id !== id)
  }),

  setStatus: action((state, status) => {
    state.status = status
  }),

  setError: action((state, error) => {
    state.error = error
  }),

  clear: action((state) => {
    state.data = null
    state.emailAliases = []
    state.phoneAliases = []
    state.inboundEmail = null
    state.twilioPhoneNumber = null
    state.status = 'idle'
    state.error = null
  }),

  load: thunk(async (actions, payload, { getState }) => {
    const force = payload?.force === true
    const state = getState()
    if (!force && (state.status === 'ready' || state.status === 'loading')) return
    if (!state.data) return

    actions.setStatus('loading')
    actions.setError(null)

    const headers = await authHeaders()
    if (!headers) {
      actions.setStatus('error')
      actions.setError('Not authenticated')
      return
    }

    const [profile, emailAliasesRes, phoneAliasesRes, inboundRes, twilioRes] = await Promise.all([
      fetchJson<{
        phoneNumber?: string | null
        firstName?: string | null
        lastName?: string | null
        email?: string | null
        onboardingCompleted?: boolean
        smsOptIn?: boolean
      }>('/api/settings/profile', headers),
      fetchJson<{ aliases?: EmailAlias[] }>('/api/settings/email-aliases', headers),
      fetchJson<{ aliases?: PhoneAlias[] }>('/api/settings/phone-aliases', headers),
      fetchJson<InboundEmailConfig>('/api/settings/inbound-email', headers),
      fetchJson<{ phoneNumber?: string | null }>('/api/settings/twilio-config', headers),
    ])

    let inboundEmail = inboundRes
    if (inboundRes && !inboundRes.email) {
      try {
        const createResponse = await fetch('/api/settings/inbound-email', {
          method: 'POST',
          headers,
        })
        if (createResponse.ok) {
          inboundEmail = (await createResponse.json()) as InboundEmailConfig
        }
      } catch {
        /* keep whatever we have */
      }
    }

    if (!profile && !emailAliasesRes && !phoneAliasesRes && !inboundRes && !twilioRes) {
      actions.setStatus('error')
      actions.setError('Failed to load profile')
      return
    }

    actions.setPageData({
      core: {
        phoneNumber: profile?.phoneNumber ?? null,
        firstName: profile?.firstName ?? null,
        lastName: profile?.lastName ?? null,
        email: profile?.email ?? state.data.email,
        onboardingCompleted: profile?.onboardingCompleted ?? null,
        smsOptIn: profile?.smsOptIn === true,
      },
      emailAliases: emailAliasesRes?.aliases ?? [],
      phoneAliases: phoneAliasesRes?.aliases ?? [],
      inboundEmail: inboundEmail ?? null,
      twilioPhoneNumber: twilioRes?.phoneNumber ?? null,
    })
  }),
}

export default profileModel
