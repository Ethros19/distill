import { NextRequest, NextResponse } from 'next/server'
import { fetchFeed } from '@/lib/feed-fetch'
import { countTopics, topicsOf } from '@/lib/feed-topics'
import { isPublicUrl } from '@/lib/source-suggestions'

/** Some feeds tag every story with dozens of names. The most used are the real topics. */
const MAX_SHOWN = 60

/** The topics a feed labels its stories with, to choose from before it is saved */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { url?: unknown } | null
  const url = typeof body?.url === 'string' ? body.url.trim() : ''
  if (!isPublicUrl(url)) {
    return NextResponse.json({ error: 'Enter the feed’s full address first, starting with https://' }, { status: 400 })
  }

  try {
    const { items } = await fetchFeed(url)
    return NextResponse.json({
      topics: countTopics(items).slice(0, MAX_SHOWN),
      stories: items.length,
      unlabelled: items.filter((item) => topicsOf(item).length === 0).length,
    })
  } catch (error) {
    console.error(`Could not read topics from ${url}:`, error)
    return NextResponse.json(
      { error: 'Distill couldn’t read a feed at this address. Check that it is the feed’s own address, not a page on the site.' },
      { status: 422 },
    )
  }
}
