import { esc } from '@/lib/digest'
import { publicIssues } from '@/lib/issues'
import { renderIssue, renderMessage } from '@/lib/news-html'
import { notFound, openPage, page } from '@/lib/news-response'

// Read on every request: at build time the page may be off
export const dynamic = 'force-dynamic'

/** The code that asks Resend is only loaded for an address that isn't here */
const arrivedFirst = (slug: string) =>
  import('@/lib/catch-up').then(({ catchUp }) => catchUp(slug)).catch((error) => {
    console.error('[news] not checked against Resend:', error instanceof Error ? error.message : error)
    return false
  })

/** One issue. Only what has been published: an id or a draft finds nothing. */
export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const view = await openPage(request)
  if (!view) return notFound()
  const { slug } = await params
  let issues = await publicIssues()
  const found = () => issues.find((i) => i.slug === slug)
  let issue = found()
  if (!issue && (await arrivedFirst(slug))) {
    issues = await publicIssues()
    issue = found()
  }
  if (!issue) return page(renderMessage(view, "That issue isn't here", 'It may have been taken down, or the link may be incomplete.', `<p><a class="go" href="${esc(`${view.base}/issues`)}">See all issues</a></p>`), { status: 404 })
  return page(renderIssue(view, issue, issues), { shared: true })
}
