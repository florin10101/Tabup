import type { CSSProperties, ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { NativeSlot } from '@/components/native/native-slot'
import { Button } from '@/components/ui/button'
import type { LegalBlock } from '@/lib/legal-content'

interface LegalPageProps {
  navTitle: string
  documents: LegalBlock[][]
}

const sans = "Calibri, 'Segoe UI', sans-serif"

const blockStyle: Record<LegalBlock['kind'], CSSProperties> = {
  title: {
    fontFamily: sans,
    fontSize: '24pt',
    fontWeight: 400,
    letterSpacing: '0.25pt',
    lineHeight: 1.15,
    margin: '0 0 5pt',
  },
  subtitle: {
    fontFamily: sans,
    fontSize: '11pt',
    fontStyle: 'italic',
    fontWeight: 400,
    letterSpacing: '0.75pt',
    lineHeight: 1.15,
    margin: '0 0 5pt',
  },
  heading: {
    fontFamily: sans,
    fontSize: '12pt',
    fontWeight: 700,
    lineHeight: 1.15,
    margin: '10pt 0 5pt',
  },
  paragraph: {
    fontFamily: sans,
    fontSize: '10.5pt',
    fontWeight: 400,
    lineHeight: 1.15,
    margin: '0 0 6pt',
  },
}

const LINK = /([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})|(www\.[^\s]+)/g

function LegalText({ text }: { text: string }) {
  const nodes: ReactNode[] = []
  let last = 0
  for (const match of text.matchAll(LINK)) {
    const start = match.index ?? 0
    if (start > last) nodes.push(text.slice(last, start))
    const email = match[1]
    if (email) {
      nodes.push(
        <a key={start} href={`mailto:${email}`} className="text-foreground hover:underline">
          {email}
        </a>,
      )
    } else {
      let url = match[2]
      let trailing = ''
      while (url.length > 0 && /[.,;:)]$/.test(url)) {
        trailing = url.slice(-1) + trailing
        url = url.slice(0, -1)
      }
      nodes.push(
        <a
          key={start}
          href={`https://${url}`}
          className="text-foreground hover:underline"
          target="_blank"
          rel="noopener noreferrer"
        >
          {url}
        </a>,
      )
      if (trailing) nodes.push(trailing)
    }
    last = start + match[0].length
  }
  if (last < text.length) nodes.push(text.slice(last))
  return <>{nodes}</>
}

function LegalBlockView({ block }: { block: LegalBlock }) {
  const style = {
    ...blockStyle[block.kind],
    ...(block.spacious ? { marginBottom: '12pt' } : null),
  }
  const content = <LegalText text={block.text} />
  if (block.kind === 'title') {
    return <h1 style={style} className="text-foreground">{content}</h1>
  }
  if (block.kind === 'heading') {
    return <h2 style={style} className="text-foreground">{content}</h2>
  }
  return (
    <p style={style} className="text-foreground">
      {content}
    </p>
  )
}

export function LegalPage({ navTitle, documents }: LegalPageProps) {
  const navigate = useNavigate()

  return (
    <main className="h-dvh flex flex-col bg-background overflow-hidden">
      <header className="shrink-0 border-b bg-background pt-[env(safe-area-inset-top)]">
        <div className="mx-auto max-w-2xl px-4 h-14 flex items-center justify-center relative">
          <NativeSlot id="legal.back" group="legal.header.leading" label="Go back" symbol="chevron.left" onPress={() => navigate(-1)}>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="absolute left-4 -ml-2"
              onClick={() => navigate(-1)}
              aria-label="Go back"
            >
              <ArrowLeft className="size-4" />
            </Button>
          </NativeSlot>
          <p className="text-base font-semibold truncate px-12">{navTitle}</p>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-2xl px-6 py-8">
          {documents.map((blocks, docIndex) => (
            <article
              key={blocks[0]?.text ?? docIndex}
              className={docIndex > 0 ? 'mt-10 border-t border-border pt-8' : undefined}
            >
              {blocks.map((block, index) => (
                <LegalBlockView key={`${block.kind}-${index}`} block={block} />
              ))}
            </article>
          ))}
        </div>
      </div>
    </main>
  )
}
