"use client"

/**
 * Tiny external store for signals that are being saved. Creating or editing a
 * signal takes a while (keyword resolution, a spend sweep, search indexing),
 * so the Signals tab renders a placeholder card for a signal being created and
 * a loading state on a signal being edited instead of waiting on the dialog.
 */

import { useSyncExternalStore } from "react"

export interface PendingSignal {
  id: string
  name: string
  type: "budget" | "date"
  config: Record<string, unknown>
}

const EMPTY_PENDING: readonly PendingSignal[] = []
const EMPTY_UPDATING: ReadonlySet<string> = new Set()

let pending: readonly PendingSignal[] = EMPTY_PENDING
let updating: ReadonlySet<string> = EMPTY_UPDATING
let nextId = 0
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function startPendingSignal(input: Omit<PendingSignal, "id">): string {
  const id = `pending-${++nextId}`
  pending = [{ id, ...input }, ...pending]
  emit()
  return id
}

export function finishPendingSignal(id: string) {
  pending = pending.filter((signal) => signal.id !== id)
  emit()
}

export function startSignalUpdate(id: string) {
  updating = new Set(updating).add(id)
  emit()
}

export function finishSignalUpdate(id: string) {
  const next = new Set(updating)
  next.delete(id)
  updating = next
  emit()
}

export function usePendingSignals(): readonly PendingSignal[] {
  return useSyncExternalStore(
    subscribe,
    () => pending,
    () => EMPTY_PENDING,
  )
}

export function useUpdatingSignalIds(): ReadonlySet<string> {
  return useSyncExternalStore(
    subscribe,
    () => updating,
    () => EMPTY_UPDATING,
  )
}
