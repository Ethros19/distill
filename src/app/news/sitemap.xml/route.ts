import { publicIssues } from '@/lib/issues'
import { renderSitemap } from '@/lib/news-html'
import { notFound, openPage, xml } from '@/lib/news-response'

// Read on every request: at build time the page may be off
export const dynamic = 'force-dynamic'

/** For search engines */
export async function GET(request: Request) {
  const view = await openPage(request)
  return view ? xml(renderSitemap(view, await publicIssues())) : notFound()
}
