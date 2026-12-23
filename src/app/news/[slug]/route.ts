import { esc } from '@/lib/digest'
import { publicIssues } from '@/lib/issues'
import { renderIssue, renderMessage } from '@/lib/news-html'
import { notFound, openPage, page } from '@/lib/news-response'

// Read on every request: at build time the page may be off
export const dynamic = 'force-dynamic'

const MORE = 3

/** One issue. Only what has been published: an id or a draft finds nothing. */
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const view = await openPage(request)
  if (!view) return notFound()
  const [{ slug }, issues] = await Promise.all([params, publicIssues()])
  const issue = issues.find((i) => i.slug === slug)
  if (!issue) return page(renderMessage(view, "That issue isn't here", 'It may have been taken down, or the link may be incomplete.', `<p><a class="go" href="${esc(view.base)}">See all issues</a></p>`), { status: 404 })
  return page(renderIssue(view, issue, issues.filter((i) => i !== issue).slice(0, MORE)), { shared: true })
}
