import type * as React from 'react'
import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

const MINOR_WORDS = new Set([
  'a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'if', 'in', 'nor', 'of', 'on', 'or', 'per', 'the', 'to', 'via', 'vs',
])

/** Title-cases a string: minor words stay lowercase (except first/last), existing capitals are preserved. */
export function toTitleCase(text: string): string {
  const words = text.split(/(\s+)/)
  const lastWordIndex = words.reduce((last, part, i) => (/\S/.test(part) ? i : last), -1)

  return words
    .map((part, i) => {
      if (!/\S/.test(part)) return part
      const match = part.match(/^([^A-Za-z0-9]*)([A-Za-z0-9].*)$/)
      if (!match) return part
      const [, prefix, word] = match
      const bare = word.replace(/[^A-Za-z]+$/, '').toLowerCase()
      const isEdge = i === 0 || i === lastWordIndex
      if (!isEdge && MINOR_WORDS.has(bare)) return part
      return prefix + word.charAt(0).toUpperCase() + word.slice(1)
    })
    .join('')
}

/** Applies `toTitleCase` to every plain-string child, leaving elements and numbers untouched. */
export function titleCaseChildren(children: React.ReactNode): React.ReactNode {
  if (typeof children === 'string') return toTitleCase(children)
  if (Array.isArray(children)) {
    return children.map((child, i) => (typeof child === 'string' ? toTitleCase(child) : child))
  }
  return children
}
