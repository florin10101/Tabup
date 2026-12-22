import { useEffect, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { useAssistantContext } from '@/lib/assistant/assistant-provider'

function useActiveSection(ids: string[]): string | null {
  const [active, setActive] = useState<string | null>(ids[0] ?? null)

  useEffect(() => {
    const visible = new Set<string>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target.id)
          else visible.delete(entry.target.id)
        }
        const first = ids.find((id) => visible.has(id))
        if (first) setActive(first)
      },
      { rootMargin: '-80px 0px -55% 0px' },
    )
    for (const id of ids) {
      const el = document.getElementById(id)
      if (el) observer.observe(el)
    }
    return () => observer.disconnect()
  }, [ids])

  return active
}

/** Renders nothing. Reports the section in view to the assistant. */
export function SectionTracker({ sections }: { sections: { id: string }[] }) {
  const { setHelpSection } = useAssistantContext()
  const ids = sections.map((s) => s.id)
  const active = useActiveSection(ids)

  useEffect(() => {
    setHelpSection(active)
    return () => setHelpSection(null)
  }, [active, setHelpSection])

  return null
}

function TocLinks({
  sections,
  active,
}: {
  sections: { id: string; heading: string }[]
  active: string | null
}) {
  return (
    <ul className="flex flex-col gap-1">
      {sections.map((section) => (
        <li key={section.id}>
          <a
            href={`#${section.id}`}
            aria-current={active === section.id ? 'location' : undefined}
            className={`block rounded-md px-2 py-1.5 text-sm transition-colors ${
              active === section.id
                ? 'bg-muted font-medium text-foreground'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {section.heading}
          </a>
        </li>
      ))}
    </ul>
  )
}

export function ArticleTocInline({ sections }: { sections: { id: string; heading: string }[] }) {
  const active = useActiveSection(sections.map((s) => s.id))

  if (sections.length < 2) return null

  return (
    <details className="group rounded-xl border bg-card xl:hidden">
      <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-medium">
        On this page
        <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <nav aria-label="On this page" className="border-t px-2 py-2">
        <TocLinks sections={sections} active={active} />
      </nav>
    </details>
  )
}

export function ArticleTocSidebar({ sections }: { sections: { id: string; heading: string }[] }) {
  const active = useActiveSection(sections.map((s) => s.id))
  if (sections.length < 2) return null

  return (
    <nav aria-label="On this page" className="sticky top-24 hidden xl:block">
      <p className="mb-2 px-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">On this page</p>
      <TocLinks sections={sections} active={active} />
    </nav>
  )
}
