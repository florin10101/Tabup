/**
 * Read-only help-center tool. Article text comes from help-articles.js,
 * bundled from apps/web/src/lib/help/articles.ts:
 *   npx esbuild apps/web/src/lib/help/articles.ts --bundle --platform=node --format=cjs --outfile=apps/backend/services/assistant/help-articles.js
 */

const { tool } = require('ai');
const { z } = require('zod');
const { articleToPlainText, getArticle, searchArticles } = require('./help-articles');

function createHelpTools() {
  return {
    getHelpArticle: tool({
      description:
        "Get the full text of a help article about how to use the app. Use for any 'how do I', 'where is', 'what does' or 'why isn't' question about the app itself. Pass the slug from the help index. If the slug is unknown, the closest articles are returned instead.",
      inputSchema: z.object({
        slug: z.string().describe("Article slug from the help index, e.g. 'forward-email-receipts'"),
      }),
      execute: async ({ slug }) => {
        const article = getArticle(slug);
        if (!article) {
          const closest = searchArticles(String(slug).replace(/-/g, ' '), 3);
          return {
            success: false,
            error: `No help article with slug "${slug}".`,
            closestMatches: closest.map((a) => ({ slug: a.slug, title: a.title, summary: a.summary })),
          };
        }
        return {
          success: true,
          slug: article.slug,
          title: article.title,
          summary: article.summary,
          url: `/help/${article.slug}`,
          content: articleToPlainText(article),
          sections: article.sections.map((s) => ({ id: s.id, heading: s.heading })),
        };
      },
    }),
  };
}

/** Trust client slug/section only when they match a real article. */
function resolveHelpContext(pageContext) {
  if (!pageContext || pageContext.type !== 'help') return null;
  const article = typeof pageContext.slug === 'string' ? getArticle(pageContext.slug) : undefined;
  if (!article) return { type: 'help' };
  const section = article.sections.find((s) => s.id === pageContext.section);
  return {
    type: 'help',
    slug: article.slug,
    title: article.title,
    section: section ? section.heading : undefined,
  };
}

module.exports = {
  createHelpTools,
  resolveHelpContext,
};
