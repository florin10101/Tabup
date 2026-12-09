import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { getCategory, type HelpArticle } from '@/lib/help/articles'
import { CategoryIcon } from './category-icon'

export function ArticleRow({ article, showCategory = false }: { article: HelpArticle; showCategory?: boolean }) {
  return (
    <Link
      to={`/help/${article.slug}`}
      className="group flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
    >
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-foreground">{article.title}</p>
        <p className="mt-0.5 text-sm text-muted-foreground text-pretty">{article.summary}</p>
        {showCategory && (
          <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            <CategoryIcon category={article.category} className="size-3" />
            {getCategory(article.category).title}
          </p>
        )}
      </div>
      <ChevronRight
        className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
        aria-hidden="true"
      />
    </Link>
  )
}

export function ArticleList({ children }: { children: React.ReactNode }) {
  return <div className="divide-y overflow-hidden rounded-xl border bg-card">{children}</div>
}
