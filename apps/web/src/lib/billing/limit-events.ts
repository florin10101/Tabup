import type { LimitReachedPayload } from './plans'

type Listener = (payload: LimitReachedPayload) => void

const listeners = new Set<Listener>()

export function isLimitReachedPayload(value: unknown): value is LimitReachedPayload {
  return !!value && typeof value === 'object' && (value as { error?: unknown }).error === 'limit_reached'
}

export function emitLimitReached(payload: LimitReachedPayload) {
  listeners.forEach((listener) => listener(payload))
}

export function subscribeLimitReached(listener: Listener) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

type ManualEntryListener = () => void

const manualEntryListeners = new Set<ManualEntryListener>()

/** Returns false when nothing is listening (the user isn't on the home screen). */
export function requestManualEntry(): boolean {
  manualEntryListeners.forEach((listener) => listener())
  return manualEntryListeners.size > 0
}

export function subscribeManualEntryRequest(listener: ManualEntryListener) {
  manualEntryListeners.add(listener)
  return () => {
    manualEntryListeners.delete(listener)
  }
}
