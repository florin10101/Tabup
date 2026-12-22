import { useRef } from 'react'

/** Returns a ref and scroll handler for a page scroll container. Header and
 * footer dividers are always visible, so `top` and `bottom` are constant and
 * no scroll tracking is performed. */
export function useScrollEdges<T extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<T>(null)
  return { ref, top: true, bottom: true, onScroll: undefined as (() => void) | undefined }
}
