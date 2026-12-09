import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import { GuideLink } from '@/components/help/guide-link'

const TOKEN_PATTERN = /(\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|`[^`\n]+`)/g
const LINK_PATTERN = /^\[([^\]]+)\]\(([^)]+)\)$/

const linkClass =
  'font-medium text-foreground underline decoration-muted-foreground/40 underline-offset-4 transition-colors hover:decoration-foreground'

export function RichText({ text }: { text: string }): ReactNode {
  return text.split(TOKEN_PATTERN).map((chunk, index) => {
    if (chunk.startsWith('**') && chunk.endsWith('**') && chunk.length > 4) {
      return (
        <strong key={index} className="font-semibold text-foreground">
          {chunk.slice(2, -2)}
        </strong>
      )
    }
    if (chunk.startsWith('`') && chunk.endsWith('`') && chunk.length > 2) {
      return (
        <code key={index} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">
          {chunk.slice(1, -1)}
        </code>
      )
    }
    const link = chunk.match(LINK_PATTERN)
    if (link) {
      const [, label, href] = link
      if (href.startsWith('/help') && !href.startsWith('//')) {
        return (
          <Link key={index} to={href} className={linkClass}>
            {label}
          </Link>
        )
      }
      if (href.startsWith('/') && !href.startsWith('//')) {
        return (
          <GuideLink key={index} href={href} className={`${linkClass} inline-flex items-baseline gap-0.5`}>
            {label}
            <ArrowUpRight className="size-3 self-center" aria-hidden="true" />
            <span className="sr-only">(leaves this guide)</span>
          </GuideLink>
        )
      }
      if (href.startsWith('https://')) {
        return (
          <a
            key={index}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className={`${linkClass} inline-flex items-baseline gap-0.5`}
          >
            {label}
            <ArrowUpRight className="size-3 self-center" aria-hidden="true" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        )
      }
      return <span key={index}>{label}</span>
    }
    return <span key={index}>{chunk}</span>
  })
}
