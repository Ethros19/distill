import { NextRequest, NextResponse } from 'next/server'
import { hasBearer } from '@/lib/cron-auth'
import { pollAllDueFeeds } from '@/lib/feed-poller'

/** New items are structured after responding, and a busy morning brings a lot of them */
export const maxDuration = 300

export async function GET(request: NextRequest) {
  if (!hasBearer(request, process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const summary = await pollAllDueFeeds()

    return NextResponse.json({
      feedsPolled: summary.feedsPolled,
      newItems: summary.newItems,
      errors: summary.errors,
    })
  } catch (error) {
    console.error('Feed cron failed:', error)
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}
