import { NextRequest, NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { feedSources } from '@/lib/schema'
import { pollAndRecord } from '@/lib/feed-poller'
import { describeFeedError } from '@/lib/feed-errors'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const maxDuration = 300

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params

    if (!UUID_REGEX.test(id)) {
      return NextResponse.json({ error: 'Invalid UUID format' }, { status: 400 })
    }

    // Fetch feed by ID — do NOT filter by enabled (Poll Now works on disabled feeds)
    const [feed] = await db
      .select()
      .from(feedSources)
      .where(eq(feedSources.id, id))

    if (!feed) {
      return NextResponse.json({ error: 'Feed source not found' }, { status: 404 })
    }

    const result = await pollAndRecord(feed)
    if (result.ok) return NextResponse.json({ newItems: result.newItems })

    const { summary, advice } = describeFeedError(result.error, feed)
    return NextResponse.json({ error: `${summary} ${advice}` }, { status: 502 })
  } catch (error) {
    console.error('Poll feed error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
