import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { updateEmail } from 'firebase/auth'
import { ArrowLeft } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { NativeSlot } from '@/components/native/native-slot'
import { Spinner } from '@/components/ui/spinner'
import { auth } from '@/lib/firebase'
import { formatPhoneInput, toUSPhoneE164 } from '@/lib/phone'
import {
  saveProfile,
  useProfile,
  verifyProfilePhone,
  type Profile,
} from '@/lib/onboarding/use-profile'
import { markOnboardingComplete } from '@/lib/onboarding/completed-cache'
import { Stepper, type StepperStep } from '@/components/onboarding/stepper'
import { WelcomeStep } from '@/components/onboarding/steps/welcome-step'
import { CaptureStep } from '@/components/onboarding/steps/capture-step'
import { ContactsStep } from '@/components/onboarding/steps/contacts-step'
import { SignalsStep } from '@/components/onboarding/steps/signals-step'
import { AssistantStep } from '@/components/onboarding/steps/assistant-step'
import { NameStep } from '@/components/onboarding/steps/name-step'
import { EmailStep } from '@/components/onboarding/steps/email-step'
import { PhoneStep } from '@/components/onboarding/steps/phone-step'
import { DoneStep } from '@/components/onboarding/steps/done-step'
import { PlanStep } from '@/components/onboarding/steps/plan-step'
import { comparePlans, preferredPlanId, type PlanId } from '@/lib/billing/plans'
import { useBillingSummary, usePlans } from '@/lib/billing/use-billing'

const INTRO_STEP_IDS = ['welcome', 'capture', 'signals', 'assistant']
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const OTP_SKIP_MS = 30_000

interface OnboardingFlowProps {
  profile: Profile
  email: string
  next: string
  initialPlanId?: string | null
}

function splitFullName(fullName: string) {
  const [firstName = '', ...rest] = fullName.trim().split(/\s+/)
  return { firstName, lastName: rest.join(' ') }
}

export function OnboardingFlow({ profile, email, next, initialPlanId = null }: OnboardingFlowProps) {
  const navigate = useNavigate()
  const { mutate } = useProfile(true)

  const steps: StepperStep[] = [
    { id: 'welcome', label: 'Welcome' },
    { id: 'capture', label: 'Capture expenses' },
    { id: 'signals', label: 'Signals' },
    { id: 'assistant', label: 'Assistant' },
    { id: 'name', label: 'Your name' },
    { id: 'email', label: 'Your email' },
    { id: 'phone', label: 'Your phone number' },
    { id: 'contacts', label: 'Save to contacts' },
    { id: 'plan', label: 'Your plan' },
    { id: 'done', label: 'All set' },
  ]

  const [stepIndex, setStepIndex] = useState(0)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [fullName, setFullName] = useState(
    [profile.firstName, profile.lastName].filter(Boolean).join(' ')
  )
  const [phone, setPhone] = useState(profile.phoneNumber ? formatPhoneInput(profile.phoneNumber) : '')
  const [emailValue, setEmailValue] = useState(email)
  const [savedEmail, setSavedEmail] = useState(email)
  const [smsConsent, setSmsConsent] = useState(false)
  const [awaitingCode, setAwaitingCode] = useState(false)
  const [verificationCode, setVerificationCode] = useState('')
  const [canSkipPhone, setCanSkipPhone] = useState(false)
  const [chosenPlanId, setChosenPlanId] = useState<PlanId | null>(initialPlanId)
  const [checkoutOpen, setCheckoutOpen] = useState(false)
  const { plans } = usePlans()
  const { summary } = useBillingSummary()
  const currentPlanId: PlanId = summary?.planId ?? 'free'
  const planOrder = plans.map((plan) => plan.id)
  const selectedPlanId =
    chosenPlanId && plans.some((plan) => plan.id === chosenPlanId)
      ? chosenPlanId
      : (preferredPlanId(plans) ?? '')
  const selectedPlanNeedsCheckout =
    !!selectedPlanId && comparePlans(selectedPlanId, currentPlanId, planOrder.length ? planOrder : undefined) > 0
  const selectedPlanName = plans.find((plan) => plan.id === selectedPlanId)?.name ?? 'your plan'

  const emailHasChanged = emailValue.trim().toLowerCase() !== savedEmail.trim().toLowerCase()

  const stepId = steps[stepIndex].id
  const scrollRef = useRef<HTMLElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const skipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 })
  }, [stepId, awaitingCode])

  useEffect(() => {
    return () => {
      if (skipTimerRef.current) clearTimeout(skipTimerRef.current)
    }
  }, [])

  const isLastStep = stepIndex === steps.length - 1
  const isIntroStep = INTRO_STEP_IDS.includes(stepId)
  const firstInputStepIndex = steps.findIndex((step) => !INTRO_STEP_IDS.includes(step.id))

  const goTo = (index: number) => {
    setError(null)
    setStepIndex(index)
  }

  const clearPhoneOtpState = () => {
    if (skipTimerRef.current) {
      clearTimeout(skipTimerRef.current)
      skipTimerRef.current = null
    }
    setAwaitingCode(false)
    setVerificationCode('')
    setCanSkipPhone(false)
  }

  const startOtpWait = () => {
    setAwaitingCode(true)
    setVerificationCode('')
    setCanSkipPhone(false)
    if (skipTimerRef.current) clearTimeout(skipTimerRef.current)
    skipTimerRef.current = setTimeout(() => {
      setCanSkipPhone(true)
    }, OTP_SKIP_MS)
  }

  const submitName = async () => {
    const { firstName, lastName } = splitFullName(fullName)
    if (!firstName || !lastName) throw new Error('Please enter your first and last name')

    const saved = await saveProfile({ firstName, lastName })
    await mutate(saved, false)
  }

  const submitEmail = async () => {
    if (!emailHasChanged) return

    const nextEmail = emailValue.trim()
    if (!EMAIL_PATTERN.test(nextEmail)) throw new Error('Please enter a valid email address')

    const user = auth.currentUser
    if (!user) throw new Error('Not signed in')

    try {
      await updateEmail(user, nextEmail)
    } catch (err: unknown) {
      const code = err && typeof err === 'object' && 'code' in err ? String((err as { code: string }).code) : ''
      if (code === 'auth/requires-recent-login') {
        throw new Error('Please sign in again before changing your email, or keep your current address.')
      }
      if (code === 'auth/email-already-in-use') {
        throw new Error('That email is already in use by another account.')
      }
      throw new Error('Could not update email. Please try again or keep your current address.')
    }
    setSavedEmail(nextEmail)
  }

  const submitPhone = async () => {
    if (awaitingCode) {
      if (!/^\d{4,10}$/.test(verificationCode.trim())) {
        throw new Error('Enter the verification code from your text message')
      }
      const verifiedPhone = toUSPhoneE164(phone)
      if (!verifiedPhone) {
        throw new Error('Please enter a valid US phone number (10 digits)')
      }
      await verifyProfilePhone(verifiedPhone, verificationCode.trim())
      await mutate()
      clearPhoneOtpState()
      return
    }

    const e164 = toUSPhoneE164(phone)
    if (!e164) {
      throw new Error('Please enter a valid US phone number (10 digits)')
    }
    if (!smsConsent) {
      throw new Error('Please agree to receive text messages to continue')
    }

    const saved = await saveProfile({ phoneNumber: e164, smsConsent: true })
    await mutate(saved, false)

    if (saved.alreadyVerified) {
      clearPhoneOtpState()
      return
    }

    startOtpWait()
    // Stay on phone step for OTP entry - throw a sentinel by returning a flag
    throw Object.assign(new Error('__awaiting_otp__'), { code: '__awaiting_otp__' })
  }

  const completeOnboarding = async () => {
    const saved = await saveProfile({ completeOnboarding: true })
    const token = await auth.currentUser?.getIdToken()
    markOnboardingComplete(token ?? null)
    await mutate(saved, false)
    navigate(next, { replace: true })
  }

  const handleContinue = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setIsSubmitting(true)

    try {
      if (stepId === 'plan' && selectedPlanNeedsCheckout) {
        setCheckoutOpen(true)
        return
      }
      if (stepId === 'name') await submitName()
      if (stepId === 'email') await submitEmail()
      if (stepId === 'phone') {
        try {
          await submitPhone()
        } catch (err) {
          if (err && typeof err === 'object' && 'code' in err && (err as { code: string }).code === '__awaiting_otp__') {
            return
          }
          throw err
        }
      }
      if (stepId === 'done') {
        await completeOnboarding()
        return
      }
      setStepIndex((index) => index + 1)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleSkipPhone = () => {
    clearPhoneOtpState()
    setError(null)
    setStepIndex((index) => index + 1)
  }

  const continueLabel = isLastStep
    ? 'Get started'
    : stepId === 'welcome'
      ? 'Get started'
      : stepId === 'phone' && awaitingCode
        ? 'Verify'
        : stepId === 'plan'
          ? `Continue with ${selectedPlanName}`
          : 'Continue'

  const canGoBack = stepIndex > 0 && !isLastStep && !(stepId === 'phone' && awaitingCode)

  return (
    <main ref={scrollRef} className="fixed inset-0 overflow-y-auto overflow-x-hidden overscroll-contain bg-background">
      <form ref={formRef} onSubmit={handleContinue} noValidate className="mx-auto flex min-h-dvh w-full max-w-md flex-col">
        <header className="sticky top-0 z-10 grid shrink-0 grid-cols-[minmax(4rem,auto)_1fr_minmax(4rem,auto)] items-center bg-background px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))] after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-6 after:bg-gradient-to-b after:from-background after:to-transparent">
          {canGoBack ? (
            <NativeSlot
              id="onboarding.back"
              group="onboarding.header.leading"
              label="Back"
              symbol="chevron.left"
              disabled={isSubmitting}
              onPress={() => goTo(stepIndex - 1)}
            >
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => goTo(stepIndex - 1)}
                disabled={isSubmitting}
                aria-label="Back"
                className="justify-self-start"
              >
                <ArrowLeft className="size-4" />
              </Button>
            </NativeSlot>
          ) : (
            <span />
          )}
          <div className="flex justify-center">
            {stepId !== 'welcome' && <Stepper steps={steps} current={stepIndex} />}
          </div>
          {isIntroStep && stepId !== 'welcome' ? (
            <NativeSlot
              id="onboarding.skip"
              group="onboarding.header.trailing"
              label="Skip"
              onPress={() => goTo(firstInputStepIndex)}
            >
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => goTo(firstInputStepIndex)}
                className="justify-self-end text-muted-foreground"
              >
                Skip
              </Button>
            </NativeSlot>
          ) : stepId === 'phone' && (!awaitingCode || canSkipPhone) ? (
            <NativeSlot
              id="onboarding.skip"
              group="onboarding.header.trailing"
              label="Skip"
              disabled={isSubmitting}
              onPress={handleSkipPhone}
            >
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleSkipPhone}
                disabled={isSubmitting}
                className="justify-self-end whitespace-nowrap text-muted-foreground"
              >
                Skip
              </Button>
            </NativeSlot>
          ) : (
            <span />
          )}
        </header>

        <div className="flex flex-1 flex-col items-center justify-center px-6 pb-24 pt-4">
          <div key={`${stepId}-${awaitingCode ? 'otp' : 'form'}`} className="w-full motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-right-4 motion-safe:duration-300">
            {stepId === 'welcome' && <WelcomeStep />}
            {stepId === 'capture' && <CaptureStep />}
            {stepId === 'contacts' && <ContactsStep />}
            {stepId === 'plan' && (
              <PlanStep
                selectedPlanId={selectedPlanId}
                onSelectedPlanChange={setChosenPlanId}
                checkoutOpen={checkoutOpen}
                onCheckoutOpenChange={setCheckoutOpen}
                onPlanActivated={() => setStepIndex((index) => index + 1)}
              />
            )}
            {stepId === 'signals' && <SignalsStep />}
            {stepId === 'assistant' && <AssistantStep />}
            {stepId === 'name' && (
              <NameStep fullName={fullName} onChange={setFullName} disabled={isSubmitting} />
            )}
            {stepId === 'email' && (
              <EmailStep
                email={emailValue}
                hasChanged={emailHasChanged}
                onChange={setEmailValue}
                disabled={isSubmitting}
              />
            )}
            {stepId === 'phone' && (
              <PhoneStep
                phone={phone}
                onChange={setPhone}
                disabled={isSubmitting}
                smsConsent={smsConsent}
                onSmsConsentChange={setSmsConsent}
                awaitingCode={awaitingCode}
                verificationCode={verificationCode}
                onVerificationCodeChange={setVerificationCode}
                canSkip={canSkipPhone}
              />
            )}
            {stepId === 'done' && <DoneStep firstName={splitFullName(fullName).firstName} />}
          </div>
        </div>

        <footer className="fixed inset-x-0 bottom-0 z-20 bg-background before:pointer-events-none before:absolute before:inset-x-0 before:-top-6 before:h-6 before:bg-gradient-to-t before:from-background before:to-transparent">
          <div className="mx-auto flex w-full max-w-md flex-col gap-3 px-4 pt-3 pb-[calc(1.25rem+var(--safe-bottom))]">
            {error && (
              <Alert variant="destructive" role="alert">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            {stepId === 'phone' && awaitingCode && canSkipPhone && (
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="h-12 w-full rounded-full text-base"
                disabled={isSubmitting}
                onClick={handleSkipPhone}
              >
                Skip
              </Button>
            )}
            <NativeSlot
              id="onboarding.continue"
              group="onboarding.footer"
              label={continueLabel}
              prominent
              disabled={isSubmitting || (stepId === 'plan' && !selectedPlanId)}
              onPress={() => formRef.current?.requestSubmit()}
            >
              <Button
                type="submit"
                size="lg"
                className="h-12 w-full rounded-full text-base"
                disabled={isSubmitting || (stepId === 'plan' && !selectedPlanId)}
              >
                {isSubmitting && <Spinner />}
                {continueLabel}
              </Button>
            </NativeSlot>
          </div>
        </footer>
      </form>
    </main>
  )
}
