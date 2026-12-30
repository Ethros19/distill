import { publicIssues } from '@/lib/issues'
import { renderArchive } from '@/lib/news-html'
import { notFound, openPage, page } from '@/lib/news-response'

// Read on every request: at build time the page may be off
export const dynamic = 'force-dynamic'

/** Every issue, by month. An issue's own address starts with its date, so none can be called this. */
export async function GET(request: Request) {
  const view = await openPage(request)
  return view ? page(renderArchive(view, await publicIssues()), { shared: true }) : notFound()
}
