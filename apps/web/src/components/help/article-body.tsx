import { Info, Lightbulb } from 'lucide-react'
import type { HelpBlock, HelpSection } from '@/lib/help/articles'
import { RichText } from './rich-text'

function Block({ block }: { block: HelpBlock }) {
  switch (block.type) {
    case 'p':
      return (
        <p className="text-pretty leading-7 text-foreground/90">
          <RichText text={block.text} />
        </p>
      )
    case 'list':
      return (
        <ul className="flex flex-col gap-2 pl-5 text-foreground/90">
          {block.items.map((item) => (
            <li key={item} className="list-disc text-pretty leading-7 marker:text-muted-foreground">
              <RichText text={item} />
            </li>
          ))}
        </ul>
      )
    case 'steps':
      return (
        <ol className="flex flex-col gap-5">
          {block.items.map((item, index) => (
            <li key={item.title} className="flex gap-4">
              <span
                aria-hidden="true"
                className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground"
              >
                {index + 1}
              </span>
              <div className="min-w-0 flex-1 pt-0.5">
                <p className="font-medium text-foreground">{item.title}</p>
                {item.body && (
                  <p className="mt-1 text-pretty leading-7 text-muted-foreground">
                    <RichText text={item.body} />
                  </p>
                )}
              </div>
            </li>
          ))}
        </ol>
      )
    case 'tip':
    case 'note': {
      const isTip = block.type === 'tip'
      const Icon = isTip ? Lightbulb : Info
      return (
        <aside className="flex gap-3 rounded-xl border bg-muted/50 p-4">
          <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <p className="text-pretty text-sm leading-6 text-foreground/90">
            <span className="font-semibold text-foreground">{isTip ? 'Tip: ' : 'Note: '}</span>
            <RichText text={block.text} />
          </p>
        </aside>
      )
    }
  }
}

export function ArticleBody({ sections }: { sections: HelpSection[] }) {
  return (
    <div className="flex flex-col gap-10">
      {sections.map((section) => (
        <section key={section.id} id={section.id} aria-labelledby={`${section.id}-heading`} className="scroll-mt-20">
          <h2 id={`${section.id}-heading`} className="mb-4 text-xl font-semibold tracking-tight">
            {section.heading}
          </h2>
          <div className="flex flex-col gap-4">
            {section.blocks.map((block, index) => (
              <Block key={index} block={block} />
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
