import { Link } from 'react-router-dom'
import { Smartphone } from 'lucide-react'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { StepHeading } from '@/components/onboarding/step-heading'
import { formatPhoneInput } from '@/lib/phone'

interface PhoneStepProps {
  phone: string
  onChange: (value: string) => void
  disabled: boolean
  smsConsent: boolean
  onSmsConsentChange: (value: boolean) => void
  awaitingCode: boolean
  verificationCode: string
  onVerificationCodeChange: (value: string) => void
  canSkip: boolean
}

export function PhoneStep({
  phone,
  onChange,
  disabled,
  smsConsent,
  onSmsConsentChange,
  awaitingCode,
  verificationCode,
  onVerificationCodeChange,
  canSkip,
}: PhoneStepProps) {
  if (awaitingCode) {
    return (
      <div className="flex w-full flex-col gap-6">
        <StepHeading
          icon={Smartphone}
          title="Enter verification code"
          description={`We texted a code to ${phone}. Enter it below to confirm this number.`}
        />
        <div className="flex flex-col gap-2">
          <Label htmlFor="otp" className="sr-only">
            Verification code
          </Label>
          <Input
            id="otp"
            type="text"
            inputMode="numeric"
            autoFocus
            autoComplete="one-time-code"
            placeholder="123456"
            value={verificationCode}
            onChange={(e) => onVerificationCodeChange(e.target.value.replace(/\D/g, '').slice(0, 10))}
            disabled={disabled}
            required
            className="h-11 rounded-xl text-center text-base tabular-nums tracking-widest md:text-base"
          />
          {canSkip && (
            <p className="text-balance text-center text-xs text-muted-foreground">
              Didn&apos;t get a code? You can skip and verify later in Settings.
            </p>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="flex w-full flex-col gap-6">
      <StepHeading
        icon={Smartphone}
        title="Your phone number"
        description="Text receipts to Tab Up from this number."
      />
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="phone" className="sr-only">
            Phone number
          </Label>
          <Input
            id="phone"
            type="tel"
            inputMode="tel"
            autoFocus
            autoComplete="tel"
            placeholder="+1 (555) 555-5555"
            value={phone}
            onChange={(e) => onChange(formatPhoneInput(e.target.value))}
            disabled={disabled}
            required
            className="h-11 rounded-xl text-center text-base tabular-nums md:text-base"
          />
        </div>
        <div className="flex items-start gap-3">
          <Checkbox
            id="onboarding-sms-consent"
            checked={smsConsent}
            onCheckedChange={(value) => onSmsConsentChange(value === true)}
            className="mt-0.5"
            disabled={disabled}
          />
          <label
            htmlFor="onboarding-sms-consent"
            className="cursor-pointer text-xs leading-relaxed text-muted-foreground"
          >
            By providing your phone number and checking this box, you agree to receive transactional
            text messages from Tab Up regarding your receipt submissions. Message frequency varies
            based on your activity. Message and data rates may apply. Reply STOP to opt out, HELP
            for help. View our{' '}
            <Link to="/privacy" className="underline hover:text-foreground" onClick={(e) => e.stopPropagation()}>
              Privacy Policy
            </Link>{' '}
            and{' '}
            <Link to="/terms" className="underline hover:text-foreground" onClick={(e) => e.stopPropagation()}>
              Terms of Service
            </Link>
            .
          </label>
        </div>
      </div>
    </div>
  )
}
