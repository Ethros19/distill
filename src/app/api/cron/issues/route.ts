import { NextRequest, NextResponse } from 'next/server'
import { appUrl } from '@/lib/app-url'
import { hasBearer } from '@/lib/cron-auth'
import { fillChoices } from '@/lib/article-rounds'

/** One article takes a few minutes, so each run writes one */
export const maxDuration = 300

/** The last of its times in vercel.json, which only says so when there are too few */
const LAST = '50 7 * * 1'

/** After the weekly synthesis: writes the articles to choose from, one each time, until there are enough. It never publishes or sends one. */
export async function GET(request: NextRequest) {
  if (!hasBearer(request, process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  try {
    const filled = await fillChoices(appUrl() ?? request.nextUrl.origin, new Date(), request.headers.get('x-vercel-cron-schedule') === LAST)
    return NextResponse.json(filled, { status: filled.error ? 500 : 200 })
  } catch (error) {
    console.error('[article] to choose from:', error)
    return NextResponse.json({ status: 'failed', error: error instanceof Error ? error.message : 'Unknown error' }, { status: 500 })
  }
}
