import { publicIssues } from '@/lib/issues'
import { renderPage } from '@/lib/news-html'
import { notFound, openPage, page } from '@/lib/news-response'

// Read on every request: at build time the page may be off
export const dynamic = 'force-dynamic'

/** The newsletter's public page */
export async function GET(request: Request) {
  const view = await openPage(request)
  return view ? page(renderPage(view, await publicIssues()), { shared: true }) : notFound()
}
