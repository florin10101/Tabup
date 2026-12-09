import { useMemo, useSyncExternalStore } from 'react'

const STORAGE_KEY = 'tabup:guide-return'

export type GuideReturn = { href: string; title: string }

const listeners = new Set<() => void>()

function readRaw(): string | null {
  try {
    return window.sessionStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

function emit() {
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  window.addEventListener('storage', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

function parse(raw: string | null): GuideReturn | null {
  if (!raw) return null
  try {
    const value = JSON.parse(raw) as Partial<GuideReturn>
    if (typeof value.href !== 'string' || typeof value.title !== 'string') return null
    if (!value.href.startsWith('/help/')) return null
    return { href: value.href, title: value.title }
  } catch {
    return null
  }
}

/** Remembers the guide the user left so the return bar can bring them back. */
export function setGuideReturn(value: GuideReturn) {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(value))
  } catch {
    return
  }
  emit()
}

export function clearGuideReturn() {
  try {
    window.sessionStorage.removeItem(STORAGE_KEY)
  } catch {
    return
  }
  emit()
}

export function useGuideReturn(): GuideReturn | null {
  const raw = useSyncExternalStore(subscribe, readRaw, () => null)
  return useMemo(() => parse(raw), [raw])
}
