import { image, notFound, openPage } from '@/lib/news-response'
import { getPhoto } from '@/lib/page-store'

// Read on every request: at build time the page may be off
export const dynamic = 'force-dynamic'

/** The author's picture */
export const GET = async (request: Request) => ((await openPage(request)) ? image(await getPhoto()) : notFound())
