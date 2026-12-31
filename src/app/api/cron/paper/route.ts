import { NextRequest, NextResponse } from 'next/server'
import { appUrl } from '@/lib/app-url'
import { hasBearer } from '@/lib/cron-auth'
import { sendDuePaper } from '@/lib/paper/make'

export const maxDuration = 300

/** In vercel.json there is a second run after this one, for when it fails */
const FIRST = '0 5 * * *'

/** Makes the daily paper that is due and schedules it for the chosen hour. Does nothing while it is off. */
export async function GET(request: NextRequest) {
  if (!hasBearer(request, process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const { sent, recipients, skipped, held, error } = await sendDuePaper(appUrl() ?? request.nextUrl.origin, { last: request.headers.get('x-vercel-cron-schedule') !== FIRST })
  return NextResponse.json({ sent, recipients: recipients.length, skipped, held, error }, { status: error && !sent ? 500 : 200 })
}
