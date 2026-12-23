import { newsView } from './issues'
import type { NewsView } from './news-html'
import { getPage } from './page-store'

/** The page's name, look and address, or null while the page is off */
export async function openPage(request: Request): Promise<NewsView | null> {
  if (!(await getPage()).on) return null
  return newsView(new URL(request.url).origin)
}

/** Kept for a minute at the edge, so a busy day doesn't reach the database */
const SHARED = 'public, max-age=0, s-maxage=60, stale-while-revalidate=60'

export const page = (html: string, { status = 200, shared = false } = {}) =>
  new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': shared ? SHARED : 'no-store' } })

export const image = (file: { type: string; bytes: Buffer } | null) =>
  file
    ? new Response(new Uint8Array(file.bytes), { headers: { 'Content-Type': file.type, 'Cache-Control': 'public, max-age=86400' } })
    : new Response(null, { status: 404 })

export const xml = (text: string) => new Response(text, { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': SHARED } })

export const notFound = () => new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' } })
