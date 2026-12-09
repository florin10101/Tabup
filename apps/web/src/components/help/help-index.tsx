import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { LifeBuoy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FloatingSearchBar } from '@/components/search/floating-search-bar'
import { useAssistantContext } from '@/lib/assistant/assistant-provider'
import {
  HELP_CATEGORIES,
  POPULAR_SLUGS,
  articlesByCategory,
  getArticle,
  searchArticles,
  type HelpArticle,
} from '@/lib/help/articles'
import { ArticleList, ArticleRow } from './article-card'
import { AskAssistantButton } from './ask-assistant-button'
import { CategoryIcon } from './category-icon'

export function HelpIndex() {
  const { assistant, isAuthed, setSearchAction, isSearchOpen, setIsSearchOpen } = useAssistantContext()
  const [query, setQuery] = useState('')
  const trimmed = query.trim()

  useEffect(() => {
    setSearchAction(() => setIsSearchOpen((prev) => !prev))
    return () => setSearchAction(null)
  }, [setSearchAction, setIsSearchOpen])

  useEffect(() => () => setIsSearchOpen(false), [setIsSearchOpen])

  useEffect(() => {
    if (!isSearchOpen) setQuery('')
  }, [isSearchOpen])

  const results = useMemo(() => (trimmed ? searchArticles(trimmed) : []), [trimmed])
  const popular = POPULAR_SLUGS.map(getArticle).filter((a): a is HelpArticle => Boolean(a))

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-10">
      <section className="flex flex-col gap-5">
        <h2 className="text-balance text-2xl font-semibold tracking-tight">How can we help?</h2>
      </section>

      {trimmed ? (
        <section aria-live="polite" className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-muted-foreground">
            {results.length === 0 ? 'No results' : `${results.length} ${results.length === 1 ? 'result' : 'results'}`}
          </h2>
          {results.length > 0 ? (
            <ArticleList>
              {results.map((article) => (
                <ArticleRow key={article.slug} article={article} showCategory />
              ))}
            </ArticleList>
          ) : (
            <div className="flex flex-col items-start gap-3 rounded-xl border bg-card p-5">
              <p className="text-sm text-muted-foreground text-pretty">
                Nothing matched &ldquo;{trimmed}&rdquo;. Try fewer words, or ask the assistant, which can answer in plain
                language.
              </p>
              <AskAssistantButton variant="primary" prompt={trimmed} />
            </div>
          )}
        </section>
      ) : (
        <>
          <section className="flex flex-col gap-3">
            <h2 className="text-sm font-semibold text-muted-foreground">Popular</h2>
            <ArticleList>
              {popular.map((article) => (
                <ArticleRow key={article.slug} article={article} />
              ))}
            </ArticleList>
          </section>

          {HELP_CATEGORIES.map((category) => (
            <section key={category.id} aria-labelledby={`cat-${category.id}`} className="flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground">
                  <CategoryIcon category={category.id} className="size-4" />
                </span>
                <h2 id={`cat-${category.id}`} className="text-base font-semibold">
                  {category.title}
                </h2>
              </div>
              <ArticleList>
                {articlesByCategory(category.id).map((article) => (
                  <ArticleRow key={article.slug} article={article} />
                ))}
              </ArticleList>
            </section>
          ))}
        </>
      )}

      <section aria-labelledby="contact-support" className="flex flex-col items-start gap-3 rounded-xl border bg-card p-5">
        <div>
          <h2 id="contact-support" className="text-base font-semibold">
            Still need help?
          </h2>
          <p className="text-sm text-muted-foreground text-pretty">
            Start a chat and the assistant will look into it with you. If it can&apos;t fix it, it will help you send a
            ticket to our team.
          </p>
        </div>
        {isAuthed ? (
          <Button onClick={() => assistant.openSupport()}>
            <LifeBuoy className="size-4" aria-hidden="true" />
            Contact support
          </Button>
        ) : (
          <Button variant="outline" asChild>
            <Link to="/auth/login">Sign in to contact support</Link>
          </Button>
        )}
      </section>

      <FloatingSearchBar
        open={isSearchOpen}
        query={query}
        onQueryChange={setQuery}
        onClose={() => setIsSearchOpen(false)}
        onAskAi={
          isAuthed
            ? (value) => {
                setIsSearchOpen(false)
                assistant.submit(value)
              }
            : undefined
        }
        placeholder="Search the help center..."
      />
    </div>
  )
}
