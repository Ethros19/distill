import { NextRequest, NextResponse } from 'next/server'
import { hasBearer } from '@/lib/cron-auth'
import { runTrends } from '@/lib/trends'

export const maxDuration = 300

/** Daily: note the weeks that ended, and write last quarter's trend report once it is over */
export async function GET(request: NextRequest) {
  if (!hasBearer(request, process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  try {
    return NextResponse.json((await runTrends()) ?? { status: 'nothing-due' })
  } catch (error) {
    console.error('Trends cron failed:', error)
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}
