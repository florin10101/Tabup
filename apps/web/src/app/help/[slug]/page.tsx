import { Link, Navigate, useParams } from 'react-router-dom'
import { ArrowUpRight, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { HelpShell } from '@/components/help/help-shell'
import { GuideLink } from '@/components/help/guide-link'
import { GuideProvider } from '@/components/help/guide-context'
import { ArticleBody } from '@/components/help/article-body'
import { ArticleList, ArticleRow } from '@/components/help/article-card'
import { ArticleTocInline, ArticleTocSidebar, SectionTracker } from '@/components/help/article-toc'
import { AskAssistantButton } from '@/components/help/ask-assistant-button'
import { getArticle, getCategory, type HelpArticle } from '@/lib/help/articles'

export default function HelpArticlePage() {
  const { slug } = useParams<{ slug: string }>()
  const article = slug ? getArticle(slug) : undefined

  if (!article) {
    return <Navigate to="/help" replace />
  }

  const category = getCategory(article.category)
  const related = article.related.map(getArticle).filter((a): a is HelpArticle => Boolean(a))
  const tocSections = article.sections.map((s) => ({ id: s.id, heading: s.heading }))

  return (
    <HelpShell title={category.title} backHref="/help" backLabel="Back">
      <GuideProvider href={`/help/${article.slug}`} title={article.title}>
        <SectionTracker sections={tocSections} />
        <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_14rem] xl:gap-12">
          <article className="mx-auto flex w-full max-w-3xl flex-col gap-8 xl:mx-0">
            <header className="flex flex-col gap-4">
              <nav aria-label="Breadcrumb" className="flex items-center gap-1 text-sm text-muted-foreground">
                <Link to="/help" className="transition-colors hover:text-foreground">
                  Help
                </Link>
                <ChevronRight className="size-3.5" aria-hidden="true" />
                <span>{category.title}</span>
              </nav>
              <h2 className="text-balance text-3xl font-semibold tracking-tight">{article.title}</h2>
              <p className="text-pretty text-lg text-muted-foreground">{article.summary}</p>
              {article.appLinks.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {article.appLinks.map((link) => (
                    <Button key={link.href + link.label} variant="outline" size="sm" asChild>
                      <GuideLink href={link.href}>
                        {link.label}
                        <ArrowUpRight className="size-3.5" aria-hidden="true" />
                        <span className="sr-only">(leaves this guide)</span>
                      </GuideLink>
                    </Button>
                  ))}
                </div>
              )}
            </header>

            <ArticleTocInline sections={tocSections} />
            <ArticleBody sections={article.sections} />

            <section aria-labelledby="still-stuck" className="flex flex-col items-start gap-3 rounded-xl border bg-card p-5">
              <h2 id="still-stuck" className="text-base font-semibold">
                Still have a question?
              </h2>
              <p className="text-sm text-muted-foreground text-pretty">
                The assistant has this guide open and can answer questions about it, or help with your own receipts.
              </p>
              <AskAssistantButton variant="primary" label="Ask about this guide" />
            </section>

            {related.length > 0 && (
              <section aria-labelledby="related" className="flex flex-col gap-3">
                <h2 id="related" className="text-base font-semibold">
                  Related articles
                </h2>
                <ArticleList>
                  {related.map((a) => (
                    <ArticleRow key={a.slug} article={a} />
                  ))}
                </ArticleList>
              </section>
            )}
          </article>

          <aside>
            <ArticleTocSidebar sections={tocSections} />
          </aside>
        </div>
      </GuideProvider>
    </HelpShell>
  )
}
