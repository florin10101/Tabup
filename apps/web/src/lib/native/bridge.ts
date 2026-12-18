import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'

/**
 * Contract between the web app and the native iOS shell.
 *
 * Web owns state, native owns rendering of swapped controls. The web side
 * never sends geometry: it publishes the live slots whose group native has
 * reported in `supportedGroups`, and native diffs by `id`.
 *
 * On iOS 26 the shell reports `supportedGroups: ["*"]`, and every live slot
 * is hidden and published so native can draw it. Below iOS 26 the list is
 * empty, so the web controls stay. A listed group name still limits the swap
 * to that group when the shell is not using "*".
 *
 * Swift plugin ("NativeChrome") must implement:
 *   - update({ slots })                         // idempotent, diff by id
 *   - getCapabilities() -> { supportedGroups }  // replayed on subscribe
 *   - event "capabilities" -> { supportedGroups }
 *   - event "action"  -> { id }
 *   - event "input"   -> { id, value }
 *   - event "insets"  -> NativeInsets
 */
export interface NativeSlotDescriptor {
  id: string
  /** Where native should place it, e.g. "header.leading", "floating.leading". */
  group: string
  order: number
  label: string
  /** SF Symbol name used by the native control. */
  symbol?: string
  badge?: boolean
  selected?: boolean
  hidden?: boolean
  prominent?: boolean
  disabled?: boolean
  /** "input" slots are native text fields; everything else is a button. */
  kind?: 'button' | 'input'
  placeholder?: string
  /** Current text of an input slot. Web owns the value; native must skip
   * re-applying it when it already matches, so typing never fights the echo. */
  value?: string
}

export interface NativeInsets {
  top: number
  bottom: number
}

export interface NativeCapabilities {
  supportedGroups: string[]
}

interface NativeChromePlugin {
  update(options: { slots: NativeSlotDescriptor[] }): Promise<void>
  getCapabilities(): Promise<NativeCapabilities>
  addListener(eventName: 'action', cb: (event: { id: string }) => void): Promise<PluginListenerHandle>
  addListener(eventName: 'input', cb: (event: { id: string; value: string }) => void): Promise<PluginListenerHandle>
  addListener(eventName: 'insets', cb: (event: NativeInsets) => void): Promise<PluginListenerHandle>
  addListener(
    eventName: 'capabilities',
    cb: (event: NativeCapabilities) => void,
  ): Promise<PluginListenerHandle>
}

export function isNativeIOS(): boolean {
  return typeof window !== 'undefined' && Capacitor.getPlatform() === 'ios'
}

let plugin: NativeChromePlugin | null = null
function getPlugin(): NativeChromePlugin {
  plugin ??= registerPlugin<NativeChromePlugin>('NativeChrome')
  return plugin
}

const EMPTY_GROUPS: readonly string[] = Object.freeze([])
let supportedGroups: readonly string[] = EMPTY_GROUPS
const groupListeners = new Set<() => void>()

function sameGroups(a: readonly string[], b: readonly string[]) {
  if (a.length !== b.length) return false
  const known = new Set(a)
  return b.every((group) => known.has(group))
}

export function setSupportedGroups(groups: readonly string[]) {
  if (sameGroups(supportedGroups, groups)) return
  supportedGroups = groups.length === 0 ? EMPTY_GROUPS : Object.freeze([...new Set(groups)])
  groupListeners.forEach((listener) => listener())
}

export function subscribeSupportedGroups(listener: () => void) {
  groupListeners.add(listener)
  return () => {
    groupListeners.delete(listener)
  }
}

export function getSupportedGroups(): readonly string[] {
  return supportedGroups
}

export function supportsGroup(groups: readonly string[], group: string): boolean {
  return groups.includes('*') || groups.includes(group)
}

export function isGroupSupported(group: string): boolean {
  return supportsGroup(supportedGroups, group)
}

const slots = new Map<string, NativeSlotDescriptor>()
const handlers = new Map<string, () => void>()
const inputHandlers = new Map<string, (value: string) => void>()
let flushQueued = false

// Many slots change in the same commit (route change, panel open). Coalesce
// them into one bridge call per tick so native applies a single transaction.
function scheduleFlush() {
  if (!isNativeIOS()) return
  if (flushQueued) return
  flushQueued = true
  queueMicrotask(() => {
    flushQueued = false
    getPlugin()
      .update({ slots: Array.from(slots.values()) })
      .catch(() => {})
  })
}

export function upsertSlot(
  descriptor: NativeSlotDescriptor,
  onPress: () => void,
  onInput?: (value: string) => void,
) {
  if (!isGroupSupported(descriptor.group)) return
  handlers.set(descriptor.id, onPress)
  if (onInput) inputHandlers.set(descriptor.id, onInput)
  else inputHandlers.delete(descriptor.id)
  const previous = slots.get(descriptor.id)
  if (previous && JSON.stringify(previous) === JSON.stringify(descriptor)) return
  slots.set(descriptor.id, descriptor)
  scheduleFlush()
}

export function removeSlot(id: string) {
  handlers.delete(id)
  inputHandlers.delete(id)
  if (slots.delete(id)) scheduleFlush()
}

export function subscribeToNative(onInsets: (insets: NativeInsets) => void): () => void {
  if (!isNativeIOS()) return () => {}
  const native = getPlugin()
  const pending = [
    native.addListener('action', ({ id }) => handlers.get(id)?.()),
    native.addListener('input', ({ id, value }) => inputHandlers.get(id)?.(value)),
    native.addListener('insets', onInsets),
    native.addListener('capabilities', ({ supportedGroups: groups }) => setSupportedGroups(groups ?? [])),
  ]
  native
    .getCapabilities()
    .then(({ supportedGroups: groups }) => setSupportedGroups(groups ?? []))
    .catch(() => {})
  return () => {
    setSupportedGroups([])
    pending.forEach((handle) => handle.then((h) => h.remove()).catch(() => {}))
  }
}
