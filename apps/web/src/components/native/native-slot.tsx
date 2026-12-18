import { useEffect, useSyncExternalStore, type HTMLAttributes, type ReactNode } from 'react'
import {
  getSupportedGroups,
  isNativeIOS,
  removeSlot,
  subscribeSupportedGroups,
  supportsGroup,
  upsertSlot,
  type NativeSlotDescriptor,
} from '@/lib/native/bridge'

// Outlines every slot in red. Keep false in committed code.
export const DEBUG_OUTLINE_SLOTS = false

const EMPTY_GROUPS: readonly string[] = Object.freeze([])
const subscribeNever = () => () => {}

export function useIsNativeIOS() {
  return useSyncExternalStore(subscribeNever, isNativeIOS, () => false)
}

export function useIsGroupNative(group: string | undefined) {
  const isIOS = useIsNativeIOS()
  const groups = useSyncExternalStore(subscribeSupportedGroups, getSupportedGroups, () => EMPTY_GROUPS)
  return Boolean(group) && isIOS && supportsGroup(groups, group as string)
}

type NativeSlotProps = Omit<NativeSlotDescriptor, 'id' | 'group' | 'order'> & {
  id: string
  group: string
  order?: number
  onPress: () => void
  /** Only for `kind="input"` slots: called with the native field's text. */
  onInput?: (value: string) => void
  /** Set false to keep the web control in place and publish nothing. */
  enabled?: boolean
  /** Set false when an enclosing NativeSlotGroup draws the debug outline. */
  outline?: boolean
  children: ReactNode
}

/**
 * Marks several slots as one native component (e.g. the camera / + / search
 * pill). Web: a plain wrapper that carries the pill's own styling. When
 * `group` is one native can draw, the pill background and border drop out
 * so they do not sit under the glass; the children still reserve space.
 */
export function NativeSlotGroup({
  children,
  className,
  id,
  group,
  ...rest
}: {
  children: ReactNode
  className?: string
  id: string
  group?: string
} & Omit<HTMLAttributes<HTMLDivElement>, 'id' | 'className' | 'children'>) {
  const native = useIsGroupNative(group)
  return (
    <div
      {...rest}
      className={[
        className ?? '',
        native ? '!border-transparent !bg-transparent !shadow-none' : '',
        DEBUG_OUTLINE_SLOTS ? '!outline-2 !outline-solid !outline-red-500 !outline-offset-1' : '',
      ].join(' ')}
      data-native-slot-debug={DEBUG_OUTLINE_SLOTS ? id : undefined}
    >
      {children}
    </div>
  )
}

/**
 * Wraps a control that may be replaced by a native (liquid glass) one.
 *
 * - Web, Android, and iOS below 26: renders `children` untouched
 *   (`display: contents`, no layout impact).
 * - iOS 26: keeps `children` mounted but invisible and inert, so the
 *   surrounding layout never shifts, and publishes the descriptor. Native
 *   draws the control and calls `onPress` when tapped.
 *
 * `hidden` and `enabled={false}` publish nothing and leave the web control
 * as authored. The wrapper element is identical in both modes so toggling
 * never remounts the children.
 */
export function NativeSlot({
  children,
  onPress,
  onInput,
  enabled = true,
  outline = true,
  order = 0,
  ...descriptor
}: NativeSlotProps) {
  const isIOS = useIsNativeIOS()
  const groups = useSyncExternalStore(subscribeSupportedGroups, getSupportedGroups, () => EMPTY_GROUPS)
  const { id, group, label, symbol, badge, selected, hidden, prominent, disabled, kind, placeholder, value } =
    descriptor
  const replaced = isIOS && enabled && !hidden && supportsGroup(groups, group)

  useEffect(() => {
    if (!replaced) return
    upsertSlot(
      { id, group, order, label, symbol, badge, selected, hidden, prominent, disabled, kind, placeholder, value },
      onPress,
      onInput,
    )
  }, [
    replaced,
    id,
    group,
    order,
    label,
    symbol,
    badge,
    selected,
    hidden,
    prominent,
    disabled,
    kind,
    placeholder,
    value,
    onPress,
    onInput,
  ])

  useEffect(() => {
    if (!replaced) return
    return () => removeSlot(id)
  }, [replaced, id])

  return (
    <span
      ref={(node) => {
        if (!node) return
        if (replaced) node.setAttribute('inert', '')
        else node.removeAttribute('inert')
      }}
      className={[
        'contents',
        replaced ? 'invisible pointer-events-none' : '',
        DEBUG_OUTLINE_SLOTS && outline
          ? '[&>*]:!outline-2 [&>*]:!outline-solid [&>*]:!outline-red-500 [&>*]:!outline-offset-1'
          : '',
      ].join(' ')}
      data-native-slot-debug={DEBUG_OUTLINE_SLOTS ? id : undefined}
    >
      {children}
    </span>
  )
}
