import { AsYouType, parsePhoneNumberFromString } from 'libphonenumber-js'

const E164_MAX_DIGITS = 15
const US_NATIONAL_LENGTH = 10

/**
 * National digits of a US number. A leading 1 is the country code (the formatted
 * value itself starts with "+1"), so it is not one of the 10 digits.
 */
function nationalDigits(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  return digits.startsWith('1') ? digits.slice(1) : digits
}

export function isValidUSPhoneNumber(phone: string): boolean {
  return nationalDigits(phone).length === US_NATIONAL_LENGTH
}

/** E.164 for a complete US number (`+1` plus 10 digits), or null. */
export function toUSPhoneE164(phone: string): string | null {
  const national = nationalDigits(phone)
  if (national.length !== US_NATIONAL_LENGTH) return null
  return `+1${national}`
}

/** Formats a US number as the user types: +1 (XXX) XXX-XXXX. Returns '' when empty. */
export function formatPhoneInput(value: string): string {
  const clean = nationalDigits(value).slice(0, US_NATIONAL_LENGTH)
  if (clean.length === 0) return ''
  if (clean.length <= 3) return `+1 (${clean}`
  if (clean.length <= 6) return `+1 (${clean.slice(0, 3)}) ${clean.slice(3)}`
  return `+1 (${clean.slice(0, 3)}) ${clean.slice(3, 6)}-${clean.slice(6)}`
}

/** Pretty-print a stored US number as +1 (XXX) XXX-XXXX. Other values are unchanged. */
export function formatUSPhoneDisplay(phone: string | null | undefined): string {
  if (!phone) return ''
  const national = nationalDigits(phone)
  if (national.length !== US_NATIONAL_LENGTH) return phone
  return `+1 (${national.slice(0, 3)}) ${national.slice(3, 6)}-${national.slice(6)}`
}

function toPlusDigits(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, E164_MAX_DIGITS)
  return digits ? `+${digits}` : '+'
}

/** Format an international number as the user types, using the country code prefix. */
export function formatInternationalPhoneInput(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, E164_MAX_DIGITS)
  if (!digits) {
    return value.includes('+') ? '+' : ''
  }
  return new AsYouType().input(`+${digits}`)
}

/** Pretty-print a stored E.164 (or formatted) number using its country pattern. */
export function formatInternationalPhoneDisplay(phone: string | null | undefined): string {
  if (!phone) return ''
  const parsed = parsePhoneNumberFromString(phone)
  if (parsed) {
    return parsed.formatInternational()
  }
  return formatInternationalPhoneInput(phone)
}

/** Strip formatting down to E.164, or null if it isn't a plausible international number. */
export function toE164(value: string): string | null {
  const plusDigits = toPlusDigits(value)
  if (!/^\+[1-9]\d{7,14}$/.test(plusDigits)) return null
  return plusDigits
}
