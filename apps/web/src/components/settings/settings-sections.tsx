import { useState, useEffect } from 'react'
import { useNavigate, Link, useLocation } from 'react-router-dom'
import { toast } from 'sonner'
import { auth } from '@/lib/firebase'
import { loginPathFor } from '@/lib/safe-return-path'
import { updateEmail, updatePassword, validatePassword } from 'firebase/auth'
import { useMediaQuery } from '@/hooks/use-media-query'
import { Button } from '@/components/ui/button'
import { NativeSlot } from '@/components/native/native-slot'
import { Checkbox } from '@/components/ui/checkbox'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { Separator } from '@/components/ui/separator'
import { getFirebaseAuthErrorMessage } from '@/lib/firebase-auth-errors'
import { useStoreActions, useStoreState } from '@/store'
import {
  Pencil,
  Plus,
  Trash2,
  LogOut,
  CreditCard,
  ChevronRight,
  AlertTriangle,
  UserPlus,
} from 'lucide-react'
import { downloadTabUpVCard } from '@/lib/tab-up-vcard'
import { Input } from '@/components/ui/input'
import { PasswordInput } from '@/components/ui/password-input'
import { AddressAutocomplete } from '@/components/address-autocomplete'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogConfirm,
  ResponsiveDialogContent,
  ResponsiveDialogDestructive,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '@/components/ui/responsive-dialog'
import { GroupColorPicker } from '@/components/group-color-picker'
import { SectionHeader } from '@/components/settings/section-header'
import { ChannelGroup, ChannelStep } from '@/components/settings/channel-steps'
import { ForwardToRow } from '@/components/settings/forward-to-row'
import { AppearanceSettings } from '@/components/settings/appearance-settings'
import { BillingSection } from '@/components/billing/billing-section'
import { SettingsHeader } from '@/components/settings/settings-header'
import { useScrollEdges } from '@/hooks/use-scroll-edges'
import { SETTINGS_SECTION_TITLES, type SettingsSection } from '@/lib/settings/sections'
import {
  formatPhoneInput,
  formatUSPhoneDisplay,
  isValidUSPhoneNumber,
  toUSPhoneE164,
} from '@/lib/phone'
import { saveProfile } from '@/lib/onboarding/use-profile'

interface InboundEmailConfig {
  email: string | null
  isActive: boolean
  createdAt?: string
}

interface IdentitySignal {
  id: string
  signal_type: 'name' | 'card_last_four' | 'address'
  signal_value: string
  label: string | null
  is_active: boolean
  created_at: string
}

const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{8,}$/

function SmsConsentCheckbox({
  id,
  checked,
  onCheckedChange,
}: {
  id: string
  checked: boolean
  onCheckedChange: (checked: boolean) => void
}) {
  return (
    <div className="flex items-start gap-2">
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={(value) => onCheckedChange(value === true)}
        className="mt-0.5"
      />
      <label htmlFor={id} className="cursor-pointer text-xs leading-relaxed text-muted-foreground">
        By providing your phone number and checking this box, you agree to receive transactional text messages from Tab Up regarding your receipt submissions. Message frequency varies based on your activity. Message and data rates may apply. Reply STOP to opt out, HELP for help. View our{' '}
        <Link to="/privacy" className="underline hover:text-foreground" onClick={(e) => e.stopPropagation()}>
          Privacy Policy
        </Link>
        {' '}and{' '}
        <Link to="/terms" className="underline hover:text-foreground" onClick={(e) => e.stopPropagation()}>
          Terms of Service
        </Link>
        .
      </label>
    </div>
  )
}

export function SettingsSections({ section }: { section: SettingsSection }) {
  const navigate = useNavigate()
  const location = useLocation()
  const isDesktop = useMediaQuery('(min-width: 768px)')
  const profile = useStoreState((state) => state.profile.data)
  const profileStatus = useStoreState((state) => state.profile.status)
  const profileReady = profileStatus === 'ready'
  const scrollEdges = useScrollEdges()
  const storeEmailAliases = useStoreState((state) => state.profile.emailAliases)
  const storePhoneAliases = useStoreState((state) => state.profile.phoneAliases)
  const storeInboundEmail = useStoreState((state) => state.profile.inboundEmail)
  const storeTwilioPhone = useStoreState((state) => state.profile.twilioPhoneNumber)
  const setEmail = useStoreActions((actions) => actions.profile.setEmail)
  const setPhoneNumber = useStoreActions((actions) => actions.profile.setPhoneNumber)
  const patchCore = useStoreActions((actions) => actions.profile.patchCore)
  const setPhoneAliasesAction = useStoreActions((actions) => actions.profile.setPhoneAliases)
  const addEmailAliasAction = useStoreActions((actions) => actions.profile.addEmailAlias)
  const removeEmailAliasAction = useStoreActions((actions) => actions.profile.removeEmailAlias)
  const addPhoneAliasAction = useStoreActions((actions) => actions.profile.addPhoneAlias)
  const removePhoneAliasAction = useStoreActions((actions) => actions.profile.removePhoneAlias)
  const loadProfile = useStoreActions((actions) => actions.profile.load)

  const userEmail = profile?.email ?? null
  const phoneNumber = profile?.phoneNumber ?? null
  const smsOptIn = profile?.smsOptIn ?? false
  const profileFullName = [profile?.firstName, profile?.lastName].filter(Boolean).join(' ') || null

  const [isCheckingAuth, setIsCheckingAuth] = useState(true)
  // Local copies used by forwarding / matching / groups (not the Profile store snapshot).
  const [emailConfig, setEmailConfig] = useState<InboundEmailConfig | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isCreating, setIsCreating] = useState(false)

  interface ReceiptGroup {
    id: string
    name: string
    color: string
    created_at: string
  }
  const [groups, setGroups] = useState<ReceiptGroup[]>([])
  const [isLoadingGroups, setIsLoadingGroups] = useState(true)

  const [twilioPhoneNumber, setTwilioPhoneNumber] = useState<string | null>(null)
  const [smsConsent, setSmsConsent] = useState(false)
  const [isSavingSmsOptIn, setIsSavingSmsOptIn] = useState(false)

  const [identitySignals, setIdentitySignals] = useState<IdentitySignal[]>([])
  const [isLoadingSignals, setIsLoadingSignals] = useState(true)

  // Profile page always reads from the store snapshot.
  const profileAliases = storeEmailAliases
  const profilePhoneAliases = storePhoneAliases
  const profileInboundEmail = storeInboundEmail
  const profileTwilioPhone = storeTwilioPhone

  const [editNameOpen, setEditNameOpen] = useState(false)
  const [editEmailOpen, setEditEmailOpen] = useState(false)
  const [addEmailOpen, setAddEmailOpen] = useState(false)
  const [editAliasEmailOpen, setEditAliasEmailOpen] = useState(false)
  const [editingAliasId, setEditingAliasId] = useState<string | null>(null)
  const [editPhoneOpen, setEditPhoneOpen] = useState(false)
  const [addPhoneOpen, setAddPhoneOpen] = useState(false)
  const [editAliasPhoneOpen, setEditAliasPhoneOpen] = useState(false)
  const [editingPhoneAliasId, setEditingPhoneAliasId] = useState<string | null>(null)
  const [addCardOpen, setAddCardOpen] = useState(false)
  const [editCardOpen, setEditCardOpen] = useState(false)
  const [editingCardId, setEditingCardId] = useState<string | null>(null)
  const [addAddressOpen, setAddAddressOpen] = useState(false)
  const [editAddressOpen, setEditAddressOpen] = useState(false)
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null)
  const [addGroupOpen, setAddGroupOpen] = useState(false)
  const [editGroupOpen, setEditGroupOpen] = useState(false)
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null)
  const [changePasswordOpen, setChangePasswordOpen] = useState(false)
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false)
  const [deleteConfirmText, setDeleteConfirmText] = useState('')
  const [isDeletingAccount, setIsDeletingAccount] = useState(false)

  const [formName, setFormName] = useState('')
  const [formEmail, setFormEmail] = useState('')
  const [formPhone, setFormPhone] = useState('')
  const [pendingPhoneVerification, setPendingPhoneVerification] = useState<string | null>(null)
  const [phoneVerificationCode, setPhoneVerificationCode] = useState('')
  const [pendingPrimaryVerification, setPendingPrimaryVerification] = useState<string | null>(null)
  const [primaryVerificationCode, setPrimaryVerificationCode] = useState('')
  const [formCardValue, setFormCardValue] = useState('')
  const [formCardIssuer, setFormCardIssuer] = useState('')
  const [formCardLabel, setFormCardLabel] = useState('')
  const [formAddress, setFormAddress] = useState('')
  const [formGroupName, setFormGroupName] = useState('')
  const [formGroupColor, setFormGroupColor] = useState('#6b7280')

  const [isSaving, setIsSaving] = useState(false)

  const returnTo = `${location.pathname}${location.search}${location.hash}`

  useEffect(() => {
    const unsubscribe = auth.onAuthStateChanged((user) => {
      if (!user) {
        navigate(loginPathFor(returnTo), { replace: true })
      } else {
        setIsCheckingAuth(false)
        if (section === 'profile') {
          // Profile page reuses the store snapshot loaded at app start.
          // Only kick a first-time load if the bootstrap hasn't finished yet.
          if (profileStatus === 'idle' || profileStatus === 'error') {
            void loadProfile()
          }
        } else if (section === 'matching') {
          fetchIdentitySignals()
        } else if (section === 'forwarding') {
          fetchEmailConfig()
          fetchTwilioConfig()
        } else if (section === 'groups') {
          fetchGroups()
        }
      }
    })
    return () => unsubscribe()
  }, [navigate, returnTo, section, profileStatus, loadProfile])

  const fetchTwilioConfig = async () => {
    try {
      const user = auth.currentUser
      if (!user) return
      const token = await user.getIdToken()
      const response = await fetch('/api/settings/twilio-config', {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (response.ok) {
        const data = await response.json()
        setTwilioPhoneNumber(data.phoneNumber || null)
      }
    } catch (err) {
      console.error('Failed to fetch Twilio config:', err)
    }
  }

  const fetchIdentitySignals = async () => {
    const user = auth.currentUser
    if (!user) return
    const token = await user.getIdToken()
    if (!token) return

    try {
      const response = await fetch('/api/settings/identity-signals', {
        headers: { Authorization: `Bearer ${token}` },
      })

      if (response.ok) {
        const data = await response.json()
        setIdentitySignals(data.signals || [])
      }
    } catch (err) {
      console.error('Failed to fetch identity signals:', err)
    } finally {
      setIsLoadingSignals(false)
    }
  }

  const addIdentitySignal = async (
    type: 'name' | 'card_last_four' | 'address',
    value: string,
    label?: string,
  ) => {
    if (!value.trim()) return

    const user = auth.currentUser
    if (!user) return
    const token = await user.getIdToken()
    if (!token) return

    setIsSaving(true)

    try {
      const response = await fetch('/api/settings/identity-signals', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          signal_type: type,
          signal_value: value.trim(),
          label: label?.trim() || null,
        }),
      })

      const data = await response.json()

      if (response.ok) {
        setIdentitySignals((prev) =>
          [...prev, data.signal].sort((a, b) => a.signal_type.localeCompare(b.signal_type)),
        )
        toast.success(
          type === 'name' ? 'Name saved' : type === 'card_last_four' ? 'Card added' : 'Address added',
        )
        return true
      } else {
        toast.error(data.error || 'Failed to add')
        return false
      }
    } catch {
      toast.error('Failed to add')
      return false
    } finally {
      setIsSaving(false)
    }
  }

  const removeIdentitySignal = async (signalId: string) => {
    const user = auth.currentUser
    if (!user) return
    const token = await user.getIdToken()
    if (!token) return

    try {
      const response = await fetch(`/api/settings/identity-signals?id=${signalId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })

      if (response.ok) {
        setIdentitySignals((prev) => prev.filter((s) => s.id !== signalId))
        toast.success('Removed')
      }
    } catch (err) {
      console.error('Failed to remove identity signal:', err)
      toast.error('Failed to remove')
    }
  }

  const updateIdentitySignal = async (
    signalId: string,
    updates: { label?: string | null; signal_value?: string },
  ) => {
    const user = auth.currentUser
    if (!user) return
    const token = await user.getIdToken()
    if (!token) return false

    setIsSaving(true)

    try {
      const response = await fetch('/api/settings/identity-signals', {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ id: signalId, ...updates }),
      })

      const data = await response.json()

      if (response.ok) {
        setIdentitySignals((prev) => prev.map((s) => (s.id === signalId ? data.signal : s)))
        toast.success('Updated')
        return true
      } else {
        toast.error(data.error || 'Failed to update')
        return false
      }
    } catch {
      toast.error('Failed to update')
      return false
    } finally {
      setIsSaving(false)
    }
  }

  const nameSignals = identitySignals.filter((s) => s.signal_type === 'name')
  const cardSignals = identitySignals.filter((s) => s.signal_type === 'card_last_four')
  const addressSignals = identitySignals.filter((s) => s.signal_type === 'address')

  const handleSmsOptInChange = async (checked: boolean) => {
    const user = auth.currentUser
    if (!user) return
    const previous = smsOptIn
    patchCore({ smsOptIn: checked })
    setIsSavingSmsOptIn(true)

    try {
      const token = await user.getIdToken()
      const response = await fetch('/api/settings/sms-opt-in', {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ smsOptIn: checked }),
      })
      const data = await response.json()
      if (!response.ok) {
        patchCore({ smsOptIn: previous })
        toast.error(data.error || 'Failed to update text message preference')
        return
      }
      patchCore({ smsOptIn: data.smsOptIn === true })
      toast.success(data.smsOptIn ? 'Opted in to text messages' : 'Opted out of text messages')
    } catch {
      patchCore({ smsOptIn: previous })
      toast.error('Failed to update text message preference')
    } finally {
      setIsSavingSmsOptIn(false)
    }
  }

  const handleUpdatePhone = async () => {
    const normalizedPhone = formPhone.trim() ? toUSPhoneE164(formPhone) : null
    const digits = normalizedPhone ? normalizedPhone.slice(2) : ''

    if (formPhone.trim() && !normalizedPhone) {
      toast.error('Please enter a valid 10-digit US phone number')
      return
    }

    if (digits.length > 0 && !smsConsent) {
      toast.error('Please agree to receive transactional text messages')
      return
    }

    setIsSaving(true)

    const user = auth.currentUser
    if (!user) return
    const token = await user.getIdToken()
    if (!token) {
      toast.error('Not authenticated')
      setIsSaving(false)
      return
    }

    try {
      const response = await fetch('/api/settings/profile', {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          phoneNumber: digits || null,
          smsConsent: digits.length > 0 ? smsConsent : undefined,
        }),
      })

      const data = await response.json()
      if (!response.ok) {
        toast.error(data.error || 'Failed to update phone number')
        return
      }

      if (data.verificationSent) {
        setPendingPrimaryVerification(data.phoneNumber)
        setPrimaryVerificationCode('')
        if (smsConsent) patchCore({ smsOptIn: true })
        toast.success('Verification code sent')
        return
      }

      setPhoneNumber(data.phoneNumber || null)
      setPendingPrimaryVerification(null)
      setPrimaryVerificationCode('')
      setEditPhoneOpen(false)
      if (digits && smsConsent) patchCore({ smsOptIn: true })
      toast.success(digits ? 'Phone number updated' : 'Phone number removed')
    } catch {
      toast.error('Failed to update phone number')
    } finally {
      setIsSaving(false)
    }
  }

  const verifyPrimaryPhone = async () => {
    if (!pendingPrimaryVerification || !/^\d{4,10}$/.test(primaryVerificationCode.trim())) {
      toast.error('Enter the verification code sent by Twilio')
      return
    }

    const user = auth.currentUser
    if (!user) return
    const token = await user.getIdToken()
    setIsSaving(true)

    try {
      const response = await fetch('/api/settings/profile/verify', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          phoneNumber: pendingPrimaryVerification,
          code: primaryVerificationCode.trim(),
        }),
      })
      const data = await response.json()
      if (!response.ok) {
        toast.error(data.error || 'Failed to verify phone number')
        return
      }

      setPhoneNumber(data.phoneNumber || null)
      setPendingPrimaryVerification(null)
      setPrimaryVerificationCode('')
      setEditPhoneOpen(false)
      toast.success('Phone number verified')
    } catch {
      toast.error('Failed to verify phone number')
    } finally {
      setIsSaving(false)
    }
  }

  const refreshPhoneAliasesIntoStore = async () => {
    const user = auth.currentUser
    if (!user) return
    const token = await user.getIdToken()
    if (!token) return

    try {
      const response = await fetch('/api/settings/phone-aliases', {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (response.ok) {
        const data = await response.json()
        setPhoneAliasesAction(data.aliases || [])
      }
    } catch (err) {
      console.error('Failed to refresh phone aliases:', err)
    }
  }

  const addPhoneAlias = async () => {
    if (!formPhone.trim()) return

    if (!smsConsent) {
      toast.error('Please agree to receive transactional text messages')
      return
    }

    const normalizedPhone = toUSPhoneE164(formPhone)
    if (!normalizedPhone) {
      toast.error('Please enter a valid 10-digit US phone number')
      return
    }

    const user = auth.currentUser
    if (!user) return
    const token = await user.getIdToken()
    if (!token) return

    setIsSaving(true)

    try {
      const response = await fetch('/api/settings/phone-aliases', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ phoneNumber: normalizedPhone, smsConsent }),
      })

      const data = await response.json()

      if (response.ok) {
        if (smsConsent) patchCore({ smsOptIn: true })
        if (data.alias) addPhoneAliasAction(data.alias)
        else await refreshPhoneAliasesIntoStore()
        if (data.alreadyVerified) {
          setAddPhoneOpen(false)
          setFormPhone('')
          setPendingPhoneVerification(null)
          setPhoneVerificationCode('')
          setSmsConsent(false)
          toast.success('Phone number added')
        } else {
          setPendingPhoneVerification(data.phoneNumber)
          setPhoneVerificationCode('')
          toast.success('Verification code sent')
        }
      } else {
        toast.error(data.error || 'Failed to add phone number')
      }
    } catch {
      toast.error('Failed to add phone number')
    } finally {
      setIsSaving(false)
    }
  }

  const verifyPhoneAlias = async () => {
    if (!pendingPhoneVerification || !/^\d{4,10}$/.test(phoneVerificationCode.trim())) {
      toast.error('Enter the verification code sent by Twilio')
      return
    }

    const user = auth.currentUser
    if (!user) return
    const token = await user.getIdToken()
    setIsSaving(true)

    try {
      const response = await fetch('/api/settings/phone-aliases/verify', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          phoneNumber: pendingPhoneVerification,
          code: phoneVerificationCode.trim(),
        }),
      })
      const data = await response.json()
      if (!response.ok) {
        toast.error(data.error || 'Failed to verify phone number')
        return
      }

      if (data.alias) addPhoneAliasAction(data.alias)
      else await refreshPhoneAliasesIntoStore()
      setAddPhoneOpen(false)
      setFormPhone('')
      setPendingPhoneVerification(null)
      setPhoneVerificationCode('')
      toast.success('Phone number verified')
    } catch {
      toast.error('Failed to verify phone number')
    } finally {
      setIsSaving(false)
    }
  }

  const removePhoneAlias = async (aliasId: string) => {
    const user = auth.currentUser
    if (!user) return
    const token = await user.getIdToken()
    if (!token) return

    try {
      const response = await fetch(`/api/settings/phone-aliases?id=${aliasId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })

      if (response.ok) {
        removePhoneAliasAction(aliasId)
        toast.success('Phone number removed')
      }
    } catch (err) {
      console.error('Failed to remove phone alias:', err)
    }
  }

  const addAlias = async () => {
    if (!formEmail.trim()) return

    const user = auth.currentUser
    if (!user) return
    const token = await user.getIdToken()
    if (!token) return

    setIsSaving(true)

    try {
      const response = await fetch('/api/settings/email-aliases', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email: formEmail.trim() }),
      })

      const data = await response.json()

      if (response.ok) {
        if (data.alias) addEmailAliasAction(data.alias)
        setAddEmailOpen(false)
        setFormEmail('')
        toast.success('Email alias added')
      } else {
        toast.error(data.error || 'Failed to add alias')
      }
    } catch {
      toast.error('Failed to add alias')
    } finally {
      setIsSaving(false)
    }
  }

  const removeAlias = async (aliasId: string) => {
    const user = auth.currentUser
    if (!user) return
    const token = await user.getIdToken()
    if (!token) return

    try {
      const response = await fetch(`/api/settings/email-aliases?id=${aliasId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })

      if (response.ok) {
        removeEmailAliasAction(aliasId)
        toast.success('Email alias removed')
      }
    } catch (err) {
      console.error('Failed to remove alias:', err)
      toast.error('Failed to remove alias')
    }
  }

  const fetchGroups = async () => {
    const user = auth.currentUser
    if (!user) return
    const token = await user.getIdToken()
    if (!token) return

    try {
      const response = await fetch('/api/groups', {
        headers: { Authorization: `Bearer ${token}` },
      })

      if (response.ok) {
        const data = await response.json()
        setGroups(data.groups || [])
      }
    } catch (err) {
      console.error('Failed to fetch groups:', err)
    } finally {
      setIsLoadingGroups(false)
    }
  }

  const addGroup = async () => {
    if (!formGroupName.trim()) return

    const user = auth.currentUser
    if (!user) return
    const token = await user.getIdToken()
    if (!token) return

    setIsSaving(true)

    try {
      const response = await fetch('/api/groups', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ name: formGroupName.trim(), color: formGroupColor }),
      })

      const data = await response.json()

      if (response.ok) {
        setGroups((prev) => [...prev, data.group].sort((a, b) => a.name.localeCompare(b.name)))
        setAddGroupOpen(false)
        setFormGroupName('')
        setFormGroupColor('#6b7280')
        toast.success('Group created')
      } else {
        toast.error(data.error || 'Failed to create group')
      }
    } catch {
      toast.error('Failed to create group')
    } finally {
      setIsSaving(false)
    }
  }

  const updateGroup = async () => {
    if (!formGroupName.trim() || !editingGroupId) return

    const user = auth.currentUser
    if (!user) return
    const token = await user.getIdToken()
    if (!token) return

    setIsSaving(true)

    try {
      const response = await fetch('/api/groups', {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          id: editingGroupId,
          name: formGroupName.trim(),
          color: formGroupColor,
        }),
      })

      if (response.ok) {
        const data = await response.json()
        setGroups((prev) =>
          prev
            .map((g) => (g.id === editingGroupId ? data.group : g))
            .sort((a, b) => a.name.localeCompare(b.name)),
        )
        setEditGroupOpen(false)
        setEditingGroupId(null)
        toast.success('Group updated')
      }
    } catch (err) {
      console.error('Failed to update group:', err)
      toast.error('Failed to update group')
    } finally {
      setIsSaving(false)
    }
  }

  const deleteGroup = async (groupId: string) => {
    const user = auth.currentUser
    if (!user) return
    const token = await user.getIdToken()
    if (!token) return

    try {
      const response = await fetch('/api/groups', {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ id: groupId }),
      })

      if (response.ok) {
        setGroups((prev) => prev.filter((g) => g.id !== groupId))
        toast.success('Group deleted')
      }
    } catch (err) {
      console.error('Failed to delete group:', err)
      toast.error('Failed to delete group')
    }
  }

  const fetchEmailConfig = async () => {
    const user = auth.currentUser
    if (!user) return
    const token = await user.getIdToken()
    if (!token) return

    try {
      const response = await fetch('/api/settings/inbound-email', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      })

      if (response.ok) {
        const data = await response.json()

        if (!data.email) {
          const createResponse = await fetch('/api/settings/inbound-email', {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
          })
          if (createResponse.ok) {
            const created = await createResponse.json()
            setEmailConfig(created)
          } else {
            setEmailConfig(data)
          }
        } else {
          setEmailConfig(data)
        }
      }
    } catch (err) {
      console.error('Failed to fetch email config:', err)
      toast.error('Failed to load email settings')
    } finally {
      setIsLoading(false)
    }
  }

  const createEmailAddress = async () => {
    const user = auth.currentUser
    if (!user) return
    const token = await user.getIdToken()
    if (!token) return

    setIsCreating(true)

    try {
      const response = await fetch('/api/settings/inbound-email', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      })

      if (response.ok) {
        const data = await response.json()
        setEmailConfig(data)
        toast.success('Forwarding address created')
      } else {
        toast.error('Failed to create email address')
      }
    } catch (err) {
      console.error('Failed to create email:', err)
      toast.error('Failed to create email address')
    } finally {
      setIsCreating(false)
    }
  }

  const handleUpdateEmail = async () => {
    if (!formEmail || formEmail === userEmail) {
      setEditEmailOpen(false)
      return
    }

    setIsSaving(true)

    try {
      const { error } = await updateEmail(auth.currentUser!, formEmail)
        .then(() => ({ error: null as Error | null }))
        .catch((error) => ({ error }))
      if (error) {
        toast.error(error.message)
      } else {
        setEmail(formEmail)
        toast.success('Confirmation email sent to your new address')
        setEditEmailOpen(false)
      }
    } catch {
      toast.error('Failed to update email')
    } finally {
      setIsSaving(false)
    }
  }

  const passwordInvalid = newPassword.length > 0 && !PASSWORD_REGEX.test(newPassword)
  const passwordMismatch = confirmPassword.length > 0 && newPassword !== confirmPassword
  const canSavePassword = PASSWORD_REGEX.test(newPassword) && newPassword === confirmPassword

  const handleChangePassword = async () => {
    if (!canSavePassword) return
    const user = auth.currentUser
    if (!user) {
      toast.error('Not authenticated')
      return
    }

    setIsSaving(true)

    try {
      const passwordStatus = await validatePassword(auth, newPassword)
      if (!passwordStatus.isValid) {
        toast.error(
          'Password must be at least 8 characters and include uppercase, lowercase, a number, and a special character.'
        )
        return
      }

      await updatePassword(user, newPassword)
      toast.success('Password updated')
      setChangePasswordOpen(false)
      setNewPassword('')
      setConfirmPassword('')
    } catch (error) {
      toast.error(getFirebaseAuthErrorMessage(error, 'update-password'))
    } finally {
      setIsSaving(false)
    }
  }

  const handleSignOut = async () => {
    await auth.signOut()
    navigate('/auth/login')
  }

  const handleDeleteAccount = async () => {
    const user = auth.currentUser
    if (!user) {
      toast.error('Not authenticated')
      return
    }

    setIsDeletingAccount(true)
    try {
      const token = await user.getIdToken()
      const response = await fetch('/api/account/delete', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })

      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        toast.error(data.error || 'Failed to delete account')
        setIsDeletingAccount(false)
        return
      }

      await auth.signOut()
      toast.success('Your account and all associated data have been deleted')
      navigate('/auth/login')
    } catch {
      toast.error('Failed to delete account')
      setIsDeletingAccount(false)
    }
  }

  const handleSaveName = async () => {
    const trimmed = formName.trim()
    if (!trimmed) return

    const parts = trimmed.split(/\s+/)
    const firstName = parts[0] || ''
    const lastName = parts.length > 1 ? parts.slice(1).join(' ') : ''

    setIsSaving(true)
    try {
      await saveProfile({ firstName, lastName })
      patchCore({
        firstName: firstName || null,
        lastName: lastName || null,
      })
      setEditNameOpen(false)
      setFormName('')
      toast.success('Name saved')
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save name')
    } finally {
      setIsSaving(false)
    }
  }

  const handleSaveCard = async () => {
    const combinedValue = `${formCardIssuer}:${formCardValue}`
    const success = await addIdentitySignal('card_last_four', combinedValue, formCardLabel || undefined)
    if (success) {
      setAddCardOpen(false)
      setFormCardValue('')
      setFormCardIssuer('')
      setFormCardLabel('')
    }
  }

  const handleSaveAddress = async () => {
    const success = await addIdentitySignal('address', formAddress)
    if (success) {
      setAddAddressOpen(false)
      setFormAddress('')
    }
  }

  // Auth is already reflected in the profile store; only block first paint when we have neither.
  if (isCheckingAuth && !profile) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background">
        <Spinner className="size-8" />
      </main>
    )
  }

  const displayedFullName = profileFullName
  const showProfileBootstrap = section === 'profile' && !profileReady && profileStatus === 'loading'

  return (
    <main className="h-dvh flex flex-col bg-background overflow-hidden">
      <SettingsHeader
        title={SETTINGS_SECTION_TITLES[section]}
        backHref="/settings"
        backLabel="Back to settings"
        scrolled={scrollEdges.top}
      />
      <div ref={scrollEdges.ref} onScroll={scrollEdges.onScroll} className="flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto max-w-3xl px-4 pb-6 pt-4 md:pb-4">
          {section === 'profile' && (
            <div className="space-y-8">
              <SectionHeader
                title="Profile"
                description="Your name, email addresses and phone numbers. Emails and phone numbers you add here are recognized as you when you forward or text a receipt."
              />

              {showProfileBootstrap ? (
                <div className="flex justify-center py-12">
                  <Spinner className="size-8" />
                </div>
              ) : (
              <section className="space-y-6">
                <div className="grid gap-1.5">
                  <label className="text-sm text-muted-foreground">Full name</label>
                  <div className="rounded-lg border overflow-hidden">
                    <div
                      className="flex items-center justify-between px-3 py-2.5 cursor-pointer hover:bg-muted/50 transition-colors"
                      onClick={() => {
                        setFormName(displayedFullName || '')
                        setEditNameOpen(true)
                      }}
                    >
                      <span className="text-sm">
                        {displayedFullName || (
                          <span className="text-muted-foreground/60">Not set</span>
                        )}
                      </span>
                      <Pencil className="size-4 text-muted-foreground" />
                    </div>
                  </div>
                </div>

                <ChannelGroup
                  title="Email Expenses to Tab Up"
                  description="Add the email addresses you'll use to forward expenses to Tab Up."
                >
                  {profileInboundEmail?.email && (
                    <ForwardToRow
                      label="Email Expenses to"
                      value={profileInboundEmail.email}
                      copyValue={profileInboundEmail.email}
                    />
                  )}
                  <ChannelStep title="Recognized Email Addresses">
                  <div className="rounded-lg border overflow-hidden">
                    {userEmail && (
                      <div
                        className="flex items-center justify-between px-3 py-2.5 border-b cursor-pointer hover:bg-muted/50 transition-colors"
                        onClick={() => {
                          setFormEmail(userEmail)
                          setEditEmailOpen(true)
                        }}
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-sm">{userEmail}</span>
                          <span className="text-xs text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                            Primary
                          </span>
                        </div>
                        <Pencil className="size-4 text-muted-foreground" />
                      </div>
                    )}
                    {profileAliases.map((alias) => (
                      <div
                        key={alias.id}
                        className="flex items-center justify-between px-3 py-2.5 border-b last:border-b-0 cursor-pointer hover:bg-muted/50 transition-colors"
                        onClick={() => {
                          setEditingAliasId(alias.id)
                          setFormEmail(alias.email)
                          setEditAliasEmailOpen(true)
                        }}
                      >
                        <span className="text-sm">{alias.email}</span>
                        <Pencil className="size-4 text-muted-foreground" />
                      </div>
                    ))}
                    <div
                      className="flex items-center gap-2 px-3 py-2.5 cursor-pointer hover:bg-muted/50 transition-colors text-muted-foreground"
                      onClick={() => {
                        setFormEmail('')
                        setAddEmailOpen(true)
                      }}
                    >
                      <Plus className="size-4" />
                      <span className="text-sm">Add email address</span>
                    </div>
                  </div>
                  </ChannelStep>
                </ChannelGroup>

                <ChannelGroup
                  title="Text Expenses to Tab Up"
                  description="Add the phone numbers you'll use to send expenses to Tab Up."
                >
                  {profileTwilioPhone && (
                    <ForwardToRow
                      label="Text Expenses to"
                      value={formatUSPhoneDisplay(profileTwilioPhone)}
                      copyValue={profileTwilioPhone}
                    />
                  )}
                  <ChannelStep title="Recognized Phone Numbers">
                  <div className="grid gap-2">
                  <div className="rounded-lg border overflow-hidden">
                    <div
                      className="flex items-center justify-between px-3 py-2.5 border-b cursor-pointer hover:bg-muted/50 transition-colors"
                      onClick={() => {
                        setFormPhone(phoneNumber ? formatPhoneInput(phoneNumber) : '')
                        setPendingPrimaryVerification(null)
                        setPrimaryVerificationCode('')
                        setSmsConsent(false)
                        setEditPhoneOpen(true)
                      }}
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-sm">
                          {formatUSPhoneDisplay(phoneNumber) || (
                            <span className="text-muted-foreground/60">Not set</span>
                          )}
                        </span>
                        <span className="text-xs text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                          Primary
                        </span>
                      </div>
                      <Pencil className="size-4 text-muted-foreground" />
                    </div>
                    {profilePhoneAliases.map((alias) => (
                      <div
                        key={alias.id}
                        className="flex items-center justify-between px-3 py-2.5 border-b last:border-b-0 cursor-pointer hover:bg-muted/50 transition-colors"
                        onClick={() => {
                          setEditingPhoneAliasId(alias.id)
                          setFormPhone(formatPhoneInput(alias.phone_number))
                          setEditAliasPhoneOpen(true)
                        }}
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-sm">
                            {formatUSPhoneDisplay(alias.phone_number)}
                          </span>
                          <span
                            className={`text-xs px-1.5 py-0.5 rounded ${alias.verified ? 'bg-success/15 text-success' : 'bg-warning/10 text-warning'}`}
                          >
                            {alias.verified ? 'Verified' : 'Pending'}
                          </span>
                        </div>
                        <Pencil className="size-4 text-muted-foreground" />
                      </div>
                    ))}
                    <div
                      className="flex items-center gap-2 px-3 py-2.5 cursor-pointer hover:bg-muted/50 transition-colors text-muted-foreground"
                      onClick={() => {
                        setFormPhone('')
                        setPendingPhoneVerification(null)
                        setPhoneVerificationCode('')
                        setSmsConsent(false)
                        setAddPhoneOpen(true)
                      }}
                    >
                      <Plus className="size-4" />
                      <span className="text-sm">Add phone number</span>
                    </div>
                  </div>
                  {!(phoneNumber || profilePhoneAliases.some((alias) => alias.verified)) && (
                    <p className="flex items-start gap-2 text-xs text-foreground text-pretty">
                      <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden="true" />
                      <span>Add and verify your phone number to start texting receipts.</span>
                    </p>
                  )}
                  </div>
                  </ChannelStep>

                <div className="flex items-center justify-between gap-4 rounded-lg border px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-sm">Text messages from Tab Up</p>
                    <p className="text-xs text-muted-foreground">
                      {smsOptIn
                        ? 'Opted in to transactional texts about receipt submissions'
                        : 'Opted out of transactional texts from Tab Up'}
                    </p>
                  </div>
                  <Switch
                    checked={smsOptIn}
                    onCheckedChange={handleSmsOptInChange}
                    disabled={isSavingSmsOptIn}
                    aria-label="Opt in to text messages from Tab Up"
                  />
                </div>
                </ChannelGroup>

                {(profileInboundEmail?.email || profileTwilioPhone) && (
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full rounded-full"
                    onClick={() =>
                      downloadTabUpVCard({
                        phone: profileTwilioPhone,
                        email: profileInboundEmail?.email ?? null,
                      })
                    }
                  >
                    <UserPlus className="size-4" aria-hidden="true" />
                    Add to Contacts
                  </Button>
                )}
              </section>
              )}
            </div>
          )}

          {section === 'appearance' && (
            <div className="space-y-6">
              <SectionHeader
                title="Appearance"
                description="Choose how Tab Up looks on this device. Your choice is remembered the next time you open the app."
              />
              <AppearanceSettings />
            </div>
          )}

          {section === 'matching' && (
            <div className="space-y-8">
              <SectionHeader
                title="Receipt Matching"
                description="Cards and addresses help us recognize which receipts are yours, so they land in your account automatically."
              />

              <section className="space-y-6">
                <div className="grid gap-1.5">
                  <label className="text-sm text-muted-foreground">
                    Credit cards (last 4 digits)
                  </label>
                  <div className="rounded-lg border overflow-hidden">
                    {isLoadingSignals ? (
                      <div className="px-3 py-2.5">
                        <Spinner className="size-4" />
                      </div>
                    ) : (
                      <>
                        {cardSignals.map((signal) => {
                          const parts = signal.signal_value.split(':')
                          const issuer = parts.length === 2 ? parts[0] : ''
                          const digits = parts.length === 2 ? parts[1] : signal.signal_value
                          const issuerLabels: Record<string, string> = {
                            visa: 'Visa',
                            mastercard: 'Mastercard',
                            amex: 'Amex',
                            discover: 'Discover',
                          }
                          return (
                            <div
                              key={signal.id}
                              className="flex items-center justify-between px-3 py-2.5 border-b last:border-b-0 cursor-pointer hover:bg-muted/50 transition-colors"
                              onClick={() => {
                                setEditingCardId(signal.id)
                                setFormCardValue(digits)
                                setFormCardIssuer(issuer)
                                setFormCardLabel(signal.label || '')
                                setEditCardOpen(true)
                              }}
                            >
                              <div className="flex items-center gap-2">
                                <CreditCard className="size-4 text-muted-foreground" />
                                {issuer && (
                                  <span className="text-sm text-muted-foreground">
                                    {issuerLabels[issuer] || issuer}
                                  </span>
                                )}
                                <span className="text-sm font-mono">****{digits}</span>
                                {signal.label && (
                                  <span className="text-xs text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                                    {signal.label}
                                  </span>
                                )}
                              </div>
                              <Pencil className="size-4 text-muted-foreground" />
                            </div>
                          )
                        })}
                        <div
                          className="flex items-center gap-2 px-3 py-2.5 cursor-pointer hover:bg-muted/50 transition-colors text-muted-foreground"
                          onClick={() => {
                            setFormCardValue('')
                            setFormCardIssuer('')
                            setFormCardLabel('')
                            setAddCardOpen(true)
                          }}
                        >
                          <Plus className="size-4" />
                          <span className="text-sm">Add card</span>
                        </div>
                      </>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Only used to help match receipts to your account
                  </p>
                </div>

                <div className="grid gap-1.5">
                  <label className="text-sm text-muted-foreground">Addresses</label>
                  <div className="rounded-lg border overflow-hidden">
                    {isLoadingSignals ? (
                      <div className="px-3 py-2.5">
                        <Spinner className="size-4" />
                      </div>
                    ) : (
                      <>
                        {addressSignals.map((signal) => (
                          <div
                            key={signal.id}
                            className="flex items-center justify-between px-3 py-2.5 border-b last:border-b-0 cursor-pointer hover:bg-muted/50 transition-colors"
                            onClick={() => {
                              setEditingAddressId(signal.id)
                              setFormAddress(signal.signal_value)
                              setEditAddressOpen(true)
                            }}
                          >
                            <span className="text-sm">{signal.signal_value}</span>
                            <Pencil className="size-4 text-muted-foreground" />
                          </div>
                        ))}
                        <div
                          className="flex items-center gap-2 px-3 py-2.5 cursor-pointer hover:bg-muted/50 transition-colors text-muted-foreground"
                          onClick={() => {
                            setFormAddress('')
                            setAddAddressOpen(true)
                          }}
                        >
                          <Plus className="size-4" />
                          <span className="text-sm">Add address</span>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </section>
            </div>
          )}

          {section === 'forwarding' && (
            <div className="space-y-6">
              <SectionHeader
                title="Forwarding"
                description="Forward emails or text photos to these addresses and they'll show up in your account automatically."
              />
              {isLoading ? (
                <div className="flex items-center justify-center py-8">
                  <Spinner className="size-5" />
                </div>
              ) : emailConfig?.email ? (
                <div className="space-y-6">
                  <ForwardToRow
                    label="Email Expenses to"
                    value={emailConfig.email}
                    copyValue={emailConfig.email}
                  />

                  {twilioPhoneNumber && (
                    <ForwardToRow
                      label="Text Expenses to"
                      value={formatUSPhoneDisplay(twilioPhoneNumber)}
                      copyValue={twilioPhoneNumber}
                    />
                  )}

                  <Button
                    type="button"
                    variant="outline"
                    className="w-full rounded-full"
                    onClick={() =>
                      downloadTabUpVCard({
                        phone: twilioPhoneNumber,
                        email: emailConfig.email,
                      })
                    }
                  >
                    <UserPlus className="size-4" />
                    Add to Contacts
                  </Button>
                </div>
              ) : (
                <div className="text-center py-8">
                  <p className="text-sm text-muted-foreground mb-3">
                    Generate a forwarding address to start receiving receipts via email
                  </p>
                  <Button onClick={createEmailAddress} disabled={isCreating}>
                    {isCreating ? (
                      <>
                        <Spinner className="mr-2 size-4" />
                        Generating...
                      </>
                    ) : (
                      'Generate address'
                    )}
                  </Button>
                </div>
              )}
            </div>
          )}

          {section === 'groups' && (
            <div className="space-y-6">
              <SectionHeader
                title="Groups"
                description="Organize your receipts into groups, like a project, client or trip, so they're easy to find and report on."
              />
              <div className="rounded-lg border overflow-hidden">
                {isLoadingGroups ? (
                  <div className="px-3 py-2.5">
                    <Spinner className="size-4" />
                  </div>
                ) : (
                  <>
                    {groups.map((group) => (
                      <div
                        key={group.id}
                        className="flex items-center justify-between px-3 py-2.5 border-b last:border-b-0 cursor-pointer hover:bg-muted/50 transition-colors"
                        onClick={() => {
                          setEditingGroupId(group.id)
                          setFormGroupName(group.name)
                          setFormGroupColor(group.color)
                          setEditGroupOpen(true)
                        }}
                      >
                        <div className="flex items-center gap-2 flex-1">
                          <div
                            className="size-3 rounded-full shrink-0"
                            style={{ backgroundColor: group.color }}
                          />
                          <span className="text-sm text-foreground">{group.name}</span>
                        </div>
                        <Pencil className="size-4 text-muted-foreground" />
                      </div>
                    ))}
                    <div
                      className="flex items-center gap-2 px-3 py-2.5 cursor-pointer hover:bg-muted/50 transition-colors text-muted-foreground"
                      onClick={() => {
                        setFormGroupName('')
                        setFormGroupColor('#6b7280')
                        setAddGroupOpen(true)
                      }}
                    >
                      <Plus className="size-4" />
                      <span className="text-sm">Add group</span>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {section === 'billing' && (
            <div className="space-y-8">
              <SectionHeader
                title="Plan and Billing"
                description="Your plan, what you've used this month and how you pay."
              />
              <BillingSection />
            </div>
          )}

          {section === 'account' && (
            <div className="space-y-8">
              <SectionHeader
                title="Account"
                description="Manage how you sign in to Tab Up."
              />

              <div className="rounded-lg border overflow-hidden">
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-3 border-b px-3 py-2.5 text-left transition-colors hover:bg-muted/50"
                  onClick={() => {
                    setFormEmail(userEmail ?? '')
                    setEditEmailOpen(true)
                  }}
                >
                  <div className="grid min-w-0 gap-0.5">
                    <span className="text-xs text-muted-foreground">Email</span>
                    <span className="truncate text-sm">{userEmail}</span>
                  </div>
                  <Pencil className="size-4 shrink-0 text-muted-foreground" />
                  <span className="sr-only">Change email</span>
                </button>
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors hover:bg-muted/50"
                  onClick={() => {
                    setNewPassword('')
                    setConfirmPassword('')
                    setChangePasswordOpen(true)
                  }}
                >
                  <div className="grid min-w-0 gap-0.5">
                    <span className="text-xs text-muted-foreground">Password</span>
                    <span className="text-sm tracking-widest">{'••••••••'}</span>
                  </div>
                  <Pencil className="size-4 shrink-0 text-muted-foreground" />
                  <span className="sr-only">Change password</span>
                </button>
              </div>

              <div className="grid gap-1.5">
                <label className="text-sm text-muted-foreground">Legal</label>
                <div className="rounded-lg border overflow-hidden">
                  <Link
                    to="/terms"
                    className="flex items-center justify-between px-3 py-2.5 border-b cursor-pointer hover:bg-muted/50 transition-colors"
                  >
                    <span className="text-sm">Terms of Service</span>
                    <ChevronRight className="size-4 text-muted-foreground" />
                  </Link>
                  <Link
                    to="/privacy"
                    className="flex items-center justify-between px-3 py-2.5 cursor-pointer hover:bg-muted/50 transition-colors"
                  >
                    <span className="text-sm">Privacy Policy</span>
                    <ChevronRight className="size-4 text-muted-foreground" />
                  </Link>
                </div>
              </div>

              <Button variant="outline" className="w-full" onClick={handleSignOut}>
                <LogOut className="size-4 mr-2" />
                Sign out
              </Button>

              <Separator />

              <Button
                variant="outline"
                className="w-full rounded-full border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => {
                  setDeleteConfirmText('')
                  setDeleteAccountOpen(true)
                }}
              >
                Delete account
              </Button>
            </div>
          )}
        </div>
      </div>

      <ResponsiveDialog open={editNameOpen} onOpenChange={setEditNameOpen}>
        <ResponsiveDialogContent>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>Edit name</ResponsiveDialogTitle>
          </ResponsiveDialogHeader>
          <ResponsiveDialogBody>
            <Input
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              placeholder="John Doe"
              autoFocus
              onKeyDown={(e) => e.key === 'Enter' && handleSaveName()}
            />
          </ResponsiveDialogBody>
          <ResponsiveDialogFooter>
            <ResponsiveDialogConfirm label="Save name" onClick={handleSaveName} loading={isSaving} disabled={!formName.trim()} />
          </ResponsiveDialogFooter>
        </ResponsiveDialogContent>
      </ResponsiveDialog>

      <ResponsiveDialog open={editEmailOpen} onOpenChange={setEditEmailOpen}>
        <ResponsiveDialogContent>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>Edit primary email</ResponsiveDialogTitle>
          </ResponsiveDialogHeader>
          <ResponsiveDialogBody>
            <Input
              type="email"
              value={formEmail}
              onChange={(e) => setFormEmail(e.target.value)}
              placeholder="you@example.com"
              autoFocus
              onKeyDown={(e) => e.key === 'Enter' && handleUpdateEmail()}
            />
          </ResponsiveDialogBody>
          <ResponsiveDialogFooter>
            <ResponsiveDialogConfirm label="Save email" onClick={handleUpdateEmail} loading={isSaving} disabled={!formEmail} />
          </ResponsiveDialogFooter>
        </ResponsiveDialogContent>
      </ResponsiveDialog>

      <ResponsiveDialog open={changePasswordOpen} onOpenChange={setChangePasswordOpen}>
        <ResponsiveDialogContent>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>Change password</ResponsiveDialogTitle>
          </ResponsiveDialogHeader>
          <ResponsiveDialogBody>
            <div className="grid gap-1.5">
              <label htmlFor="new-password" className="text-sm text-muted-foreground">
                New password
              </label>
              <PasswordInput
                id="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Min. 8 characters"
                autoComplete="new-password"
                autoFocus
                minLength={8}
                aria-invalid={passwordInvalid}
              />
              <p className="text-xs text-muted-foreground">
                Use 8+ characters with uppercase, lowercase, a number, and a special character.
              </p>
              {passwordInvalid && (
                <p className="text-xs text-destructive">
                  Password must include uppercase, lowercase, a number, and a special character.
                </p>
              )}
            </div>
            <div className="grid gap-1.5">
              <label htmlFor="confirm-password" className="text-sm text-muted-foreground">
                Confirm new password
              </label>
              <PasswordInput
                id="confirm-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                autoComplete="new-password"
                minLength={8}
                aria-invalid={passwordMismatch}
                onKeyDown={(e) => e.key === 'Enter' && handleChangePassword()}
              />
              {passwordMismatch && (
                <p className="text-xs text-destructive">Passwords don&apos;t match.</p>
              )}
            </div>
          </ResponsiveDialogBody>
          <ResponsiveDialogFooter>
            <ResponsiveDialogConfirm label="Save password" onClick={handleChangePassword} loading={isSaving} disabled={!canSavePassword} />
          </ResponsiveDialogFooter>
        </ResponsiveDialogContent>
      </ResponsiveDialog>

      <ResponsiveDialog open={addEmailOpen} onOpenChange={setAddEmailOpen}>
        <ResponsiveDialogContent>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>Add email address</ResponsiveDialogTitle>
          </ResponsiveDialogHeader>
          <ResponsiveDialogBody>
            <Input
              type="email"
              value={formEmail}
              onChange={(e) => setFormEmail(e.target.value)}
              placeholder="alias@example.com"
              autoFocus
              onKeyDown={(e) => e.key === 'Enter' && addAlias()}
            />
          </ResponsiveDialogBody>
          <ResponsiveDialogFooter>
            <ResponsiveDialogConfirm label="Save email" onClick={addAlias} loading={isSaving} disabled={!formEmail.trim()} />
          </ResponsiveDialogFooter>
        </ResponsiveDialogContent>
      </ResponsiveDialog>

      <ResponsiveDialog open={editAliasEmailOpen} onOpenChange={setEditAliasEmailOpen}>
        <ResponsiveDialogContent>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>Edit email address</ResponsiveDialogTitle>
          </ResponsiveDialogHeader>
          <ResponsiveDialogBody>
            <Input
              type="email"
              value={formEmail}
              onChange={(e) => setFormEmail(e.target.value)}
              placeholder="alias@example.com"
              autoFocus
            />
          </ResponsiveDialogBody>
          <ResponsiveDialogFooter>
            <ResponsiveDialogDestructive
              label="Delete"
              onClick={() => {
                if (editingAliasId) {
                  removeAlias(editingAliasId)
                  setEditAliasEmailOpen(false)
                }
              }}
            />
            <ResponsiveDialogConfirm
              label="Save email"
              onClick={async () => {
                if (editingAliasId && formEmail.trim()) {
                  await removeAlias(editingAliasId)
                  await addAlias()
                  setEditAliasEmailOpen(false)
                }
              }}
              loading={isSaving}
              disabled={!formEmail.trim()}
            />
          </ResponsiveDialogFooter>
        </ResponsiveDialogContent>
      </ResponsiveDialog>

      <ResponsiveDialog
        open={editPhoneOpen}
        onOpenChange={(open) => {
          setEditPhoneOpen(open)
          if (!open) {
            setPendingPrimaryVerification(null)
            setPrimaryVerificationCode('')
            setSmsConsent(false)
          }
        }}
      >
        <ResponsiveDialogContent>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>Edit phone number</ResponsiveDialogTitle>
          </ResponsiveDialogHeader>
          <ResponsiveDialogBody>
            {pendingPrimaryVerification ? (
              <>
                <p className="text-sm text-muted-foreground">
                  Enter the code Twilio sent to{' '}
                  {formatUSPhoneDisplay(pendingPrimaryVerification)}.
                </p>
                <Input
                  type="text"
                  inputMode="numeric"
                  value={primaryVerificationCode}
                  onChange={(e) =>
                    setPrimaryVerificationCode(e.target.value.replace(/\D/g, '').slice(0, 10))
                  }
                  placeholder="Verification code"
                  autoFocus
                  onKeyDown={(e) => e.key === 'Enter' && verifyPrimaryPhone()}
                />
              </>
            ) : (
              <>
                <Input
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={formPhone}
                  onChange={(e) => setFormPhone(formatPhoneInput(e.target.value))}
                  placeholder="+1 (555) 123-4567"
                  autoFocus
                  onKeyDown={(e) => e.key === 'Enter' && handleUpdatePhone()}
                />
                <SmsConsentCheckbox
                  id="sms-consent-primary"
                  checked={smsConsent}
                  onCheckedChange={setSmsConsent}
                />
              </>
            )}
          </ResponsiveDialogBody>
          <ResponsiveDialogFooter>
            <ResponsiveDialogConfirm
              label={pendingPrimaryVerification ? 'Verify phone' : 'Save phone'}
              onClick={pendingPrimaryVerification ? verifyPrimaryPhone : handleUpdatePhone}
              loading={isSaving}
              disabled={pendingPrimaryVerification ? !primaryVerificationCode.trim() : false}
            />
          </ResponsiveDialogFooter>
        </ResponsiveDialogContent>
      </ResponsiveDialog>

      <ResponsiveDialog
        open={addPhoneOpen}
        onOpenChange={(open) => {
          setAddPhoneOpen(open)
          if (!open) setSmsConsent(false)
        }}
      >
        <ResponsiveDialogContent>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>Add phone number</ResponsiveDialogTitle>
          </ResponsiveDialogHeader>
          <ResponsiveDialogBody>
            {pendingPhoneVerification ? (
              <>
                <p className="text-sm text-muted-foreground">
                  Enter the code Twilio sent to {formatUSPhoneDisplay(pendingPhoneVerification)}.
                </p>
                <Input
                  type="text"
                  inputMode="numeric"
                  value={phoneVerificationCode}
                  onChange={(e) =>
                    setPhoneVerificationCode(e.target.value.replace(/\D/g, '').slice(0, 10))
                  }
                  placeholder="Verification code"
                  autoFocus
                  onKeyDown={(e) => e.key === 'Enter' && verifyPhoneAlias()}
                />
              </>
            ) : (
              <>
                <Input
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={formPhone}
                  onChange={(e) => setFormPhone(formatPhoneInput(e.target.value))}
                  placeholder="+1 (555) 123-4567"
                  autoFocus
                  onKeyDown={(e) => e.key === 'Enter' && addPhoneAlias()}
                />
                <SmsConsentCheckbox
                  id="sms-consent-alias"
                  checked={smsConsent}
                  onCheckedChange={setSmsConsent}
                />
              </>
            )}
          </ResponsiveDialogBody>
          <ResponsiveDialogFooter>
            <ResponsiveDialogConfirm
              label={pendingPhoneVerification ? 'Verify phone' : 'Save phone'}
              onClick={pendingPhoneVerification ? verifyPhoneAlias : addPhoneAlias}
              loading={isSaving}
              disabled={pendingPhoneVerification ? !phoneVerificationCode.trim() : !isValidUSPhoneNumber(formPhone)}
            />
          </ResponsiveDialogFooter>
        </ResponsiveDialogContent>
      </ResponsiveDialog>

      <ResponsiveDialog open={editAliasPhoneOpen} onOpenChange={setEditAliasPhoneOpen}>
        <ResponsiveDialogContent>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>Edit phone number</ResponsiveDialogTitle>
          </ResponsiveDialogHeader>
          <ResponsiveDialogBody>
            <Input
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={formPhone}
              onChange={(e) => setFormPhone(formatPhoneInput(e.target.value))}
              placeholder="+1 (555) 123-4567"
              autoFocus
            />
          </ResponsiveDialogBody>
          <ResponsiveDialogFooter>
            <ResponsiveDialogDestructive
              label="Delete"
              onClick={() => {
                if (editingPhoneAliasId) {
                  removePhoneAlias(editingPhoneAliasId)
                  setEditAliasPhoneOpen(false)
                }
              }}
            />
            <ResponsiveDialogConfirm
              label="Save phone"
              onClick={async () => {
                if (editingPhoneAliasId && isValidUSPhoneNumber(formPhone)) {
                  await removePhoneAlias(editingPhoneAliasId)
                  setEditAliasPhoneOpen(false)
                  setPendingPhoneVerification(null)
                  setPhoneVerificationCode('')
                  setSmsConsent(false)
                  setAddPhoneOpen(true)
                }
              }}
              loading={isSaving}
              disabled={!isValidUSPhoneNumber(formPhone)}
            />
          </ResponsiveDialogFooter>
        </ResponsiveDialogContent>
      </ResponsiveDialog>

      <ResponsiveDialog open={addCardOpen} onOpenChange={setAddCardOpen}>
        <ResponsiveDialogContent>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>Add credit card</ResponsiveDialogTitle>
          </ResponsiveDialogHeader>
          <ResponsiveDialogBody>
            <div>
              <label className="text-sm text-muted-foreground mb-1.5 block">Card issuer</label>
              <Select value={formCardIssuer} onValueChange={setFormCardIssuer}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select issuer..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="visa">Visa</SelectItem>
                  <SelectItem value="mastercard">Mastercard</SelectItem>
                  <SelectItem value="amex">American Express</SelectItem>
                  <SelectItem value="discover">Discover</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-sm text-muted-foreground mb-1.5 block">Last 4 digits</label>
              <Input
                type="text"
                inputMode="numeric"
                value={formCardValue}
                onChange={(e) => setFormCardValue(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="1234"
                maxLength={4}
                autoComplete="one-time-code"
                data-1p-ignore
                data-lpignore="true"
              />
            </div>
            <div>
              <label className="text-sm text-muted-foreground mb-1.5 block">
                Description (optional)
              </label>
              <Input
                type="text"
                value={formCardLabel}
                onChange={(e) => setFormCardLabel(e.target.value)}
                placeholder="e.g., Work card"
                autoComplete="one-time-code"
                data-1p-ignore
                data-lpignore="true"
                onKeyDown={(e) =>
                  e.key === 'Enter' &&
                  formCardValue.length === 4 &&
                  formCardIssuer &&
                  handleSaveCard()
                }
              />
            </div>
          </ResponsiveDialogBody>
          <ResponsiveDialogFooter>
            <ResponsiveDialogConfirm
              label="Save card"
              onClick={handleSaveCard}
              loading={isSaving}
              disabled={formCardValue.length !== 4 || !formCardIssuer}
            />
          </ResponsiveDialogFooter>
        </ResponsiveDialogContent>
      </ResponsiveDialog>

      <ResponsiveDialog open={editCardOpen} onOpenChange={setEditCardOpen}>
        <ResponsiveDialogContent>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>Edit credit card</ResponsiveDialogTitle>
          </ResponsiveDialogHeader>
          <ResponsiveDialogBody>
            <div>
              <label className="text-sm text-muted-foreground mb-1.5 block">Card issuer</label>
              <Select value={formCardIssuer} onValueChange={setFormCardIssuer}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select issuer..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="visa">Visa</SelectItem>
                  <SelectItem value="mastercard">Mastercard</SelectItem>
                  <SelectItem value="amex">American Express</SelectItem>
                  <SelectItem value="discover">Discover</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-sm text-muted-foreground mb-1.5 block">Last 4 digits</label>
              <Input
                type="text"
                inputMode="numeric"
                value={formCardValue}
                onChange={(e) => setFormCardValue(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="1234"
                maxLength={4}
                autoComplete="one-time-code"
                data-1p-ignore
                data-lpignore="true"
              />
            </div>
            <div>
              <label className="text-sm text-muted-foreground mb-1.5 block">
                Description (optional)
              </label>
              <Input
                type="text"
                value={formCardLabel}
                onChange={(e) => setFormCardLabel(e.target.value)}
                placeholder="e.g., Work card"
                autoComplete="one-time-code"
                data-1p-ignore
                data-lpignore="true"
              />
            </div>
          </ResponsiveDialogBody>
          <ResponsiveDialogFooter>
            <ResponsiveDialogDestructive
              label="Delete"
              onClick={() => {
                if (editingCardId) {
                  removeIdentitySignal(editingCardId)
                  setEditCardOpen(false)
                }
              }}
            />
            <ResponsiveDialogConfirm
              label="Save card"
              onClick={async () => {
                if (editingCardId && formCardIssuer && formCardValue.length === 4) {
                  const combinedValue = `${formCardIssuer}:${formCardValue}`
                  await removeIdentitySignal(editingCardId)
                  await addIdentitySignal('card_last_four', combinedValue, formCardLabel || undefined)
                  setEditCardOpen(false)
                }
              }}
              loading={isSaving}
              disabled={formCardValue.length !== 4 || !formCardIssuer}
            />
          </ResponsiveDialogFooter>
        </ResponsiveDialogContent>
      </ResponsiveDialog>

      <ResponsiveDialog open={addAddressOpen} onOpenChange={setAddAddressOpen}>
        <ResponsiveDialogContent>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>Add address</ResponsiveDialogTitle>
          </ResponsiveDialogHeader>
          <ResponsiveDialogBody>
            <AddressAutocomplete
              value={formAddress}
              onChange={setFormAddress}
              onSelect={(selectedAddress) => {
                setFormAddress(selectedAddress)
              }}
              placeholder="Start typing an address..."
              dropdownPosition={isDesktop ? 'below' : 'above'}
              autoFocus
            />
          </ResponsiveDialogBody>
          <ResponsiveDialogFooter>
            <ResponsiveDialogConfirm label="Save address" onClick={handleSaveAddress} loading={isSaving} disabled={!formAddress.trim()} />
          </ResponsiveDialogFooter>
        </ResponsiveDialogContent>
      </ResponsiveDialog>

      <ResponsiveDialog open={editAddressOpen} onOpenChange={setEditAddressOpen}>
        <ResponsiveDialogContent>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>Edit address</ResponsiveDialogTitle>
          </ResponsiveDialogHeader>
          <ResponsiveDialogBody>
            <AddressAutocomplete
              value={formAddress}
              onChange={setFormAddress}
              onSelect={(selectedAddress) => {
                setFormAddress(selectedAddress)
              }}
              placeholder="Start typing an address..."
              dropdownPosition={isDesktop ? 'below' : 'above'}
            />
          </ResponsiveDialogBody>
          <ResponsiveDialogFooter>
            <ResponsiveDialogDestructive
              label="Delete"
              onClick={() => {
                if (editingAddressId) {
                  removeIdentitySignal(editingAddressId)
                  setEditAddressOpen(false)
                }
              }}
            />
            <ResponsiveDialogConfirm
              label="Save address"
              onClick={async () => {
                if (editingAddressId && formAddress.trim()) {
                  await removeIdentitySignal(editingAddressId)
                  const success = await addIdentitySignal('address', formAddress)
                  if (success) setEditAddressOpen(false)
                }
              }}
              loading={isSaving}
              disabled={!formAddress.trim()}
            />
          </ResponsiveDialogFooter>
        </ResponsiveDialogContent>
      </ResponsiveDialog>

      <ResponsiveDialog open={addGroupOpen} onOpenChange={setAddGroupOpen}>
        <ResponsiveDialogContent>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>Add group</ResponsiveDialogTitle>
          </ResponsiveDialogHeader>
          <ResponsiveDialogBody>
            <div>
              <label className="text-sm text-muted-foreground mb-1.5 block">Name</label>
              <Input
                value={formGroupName}
                onChange={(e) => setFormGroupName(e.target.value)}
                placeholder="Group name"
                autoFocus
                autoComplete="off"
                data-1p-ignore
                data-lpignore="true"
                onKeyDown={(e) => e.key === 'Enter' && addGroup()}
              />
            </div>
            <div>
              <label className="text-sm text-muted-foreground mb-1.5 block">Color</label>
              <GroupColorPicker value={formGroupColor} onChange={setFormGroupColor} />
            </div>
          </ResponsiveDialogBody>
          <ResponsiveDialogFooter>
            <ResponsiveDialogConfirm label="Save group" onClick={addGroup} loading={isSaving} disabled={!formGroupName.trim()} />
          </ResponsiveDialogFooter>
        </ResponsiveDialogContent>
      </ResponsiveDialog>

      <ResponsiveDialog open={editGroupOpen} onOpenChange={setEditGroupOpen}>
        <ResponsiveDialogContent>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>Edit group</ResponsiveDialogTitle>
          </ResponsiveDialogHeader>
          <ResponsiveDialogBody>
            <div>
              <label className="text-sm text-muted-foreground mb-1.5 block">Name</label>
              <Input
                value={formGroupName}
                onChange={(e) => setFormGroupName(e.target.value)}
                placeholder="Group name"
                autoFocus
                autoComplete="off"
                data-1p-ignore
                data-lpignore="true"
                onKeyDown={(e) => e.key === 'Enter' && updateGroup()}
              />
            </div>
            <div>
              <label className="text-sm text-muted-foreground mb-1.5 block">Color</label>
              <GroupColorPicker value={formGroupColor} onChange={setFormGroupColor} />
            </div>
          </ResponsiveDialogBody>
          <ResponsiveDialogFooter>
            <ResponsiveDialogDestructive
              label="Delete"
              onClick={() => {
                if (editingGroupId) {
                  deleteGroup(editingGroupId)
                  setEditGroupOpen(false)
                }
              }}
            />
            <ResponsiveDialogConfirm label="Save group" onClick={updateGroup} loading={isSaving} disabled={!formGroupName.trim()} />
          </ResponsiveDialogFooter>
        </ResponsiveDialogContent>
      </ResponsiveDialog>

      <ResponsiveDialog
        open={deleteAccountOpen}
        onOpenChange={(open) => {
          if (!isDeletingAccount) setDeleteAccountOpen(open)
        }}
      >
        <ResponsiveDialogContent>
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>Delete account</ResponsiveDialogTitle>
          </ResponsiveDialogHeader>
          <ResponsiveDialogBody>
            <p className="text-sm text-muted-foreground">
              This permanently deletes your account and every record tied to it: receipts and
              uploaded images, monitors and alerts, chat and SMS history, email/phone aliases, and
              identity signals. There is no way to undo this.
            </p>
            <div>
              <label className="text-sm text-muted-foreground mb-1.5 block">
                Type <span className="font-medium text-foreground">DELETE</span> to confirm
              </label>
              <Input
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="DELETE"
                autoFocus
                autoComplete="off"
                data-1p-ignore
                data-lpignore="true"
                disabled={isDeletingAccount}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && deleteConfirmText === 'DELETE' && !isDeletingAccount) {
                    handleDeleteAccount()
                  }
                }}
              />
            </div>
          </ResponsiveDialogBody>
          <ResponsiveDialogFooter stacked>
            <NativeSlot
              id="modal.deleteAccount.cancel"
              group="modal.footer.leading"
              order={0}
              label="Cancel"
              symbol="xmark"
              disabled={isDeletingAccount}
              onPress={() => setDeleteAccountOpen(false)}
            >
              <Button variant="outline" onClick={() => setDeleteAccountOpen(false)} disabled={isDeletingAccount}>
                Cancel
              </Button>
            </NativeSlot>
            <NativeSlot
              id="modal.deleteAccount.confirm"
              group="modal.footer.trailing"
              order={1}
              label="Delete my account"
              symbol="trash"
              prominent
              disabled={deleteConfirmText !== 'DELETE' || isDeletingAccount}
              onPress={handleDeleteAccount}
            >
              <Button
                variant="destructive"
                onClick={handleDeleteAccount}
                disabled={deleteConfirmText !== 'DELETE' || isDeletingAccount}
              >
                {isDeletingAccount ? <Spinner className="size-4 mr-2" /> : <Trash2 className="size-4 mr-2" />}
                Delete my account
              </Button>
            </NativeSlot>
          </ResponsiveDialogFooter>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </main>
  )
}
