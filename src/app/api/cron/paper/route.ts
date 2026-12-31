import { NextRequest, NextResponse } from 'next/server'
import { appUrl } from '@/lib/app-url'
import { hasBearer } from '@/lib/cron-auth'
import { sendDuePaper } from '@/lib/paper/make'

export const maxDuration = 300

/** Makes the daily paper that is due and schedules it for the chosen hour. Does nothing while it is off. */
export async function GET(request: NextRequest) {
  if (!hasBearer(request, process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const { sent, recipients, skipped, error } = await sendDuePaper(appUrl() ?? request.nextUrl.origin)
  return NextResponse.json({ sent, recipients: recipients.length, skipped, error }, { status: error && !sent ? 500 : 200 })
}
