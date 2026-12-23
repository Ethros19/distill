import { NextRequest, NextResponse } from 'next/server'
import { hasBearer } from '@/lib/cron-auth'
import { scanWebsite } from '@/lib/website-scan'

export const maxDuration = 180

/** Weekly: see if the company's website says something new about the product */
export async function GET(request: NextRequest) {
  if (!hasBearer(request, process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  try {
    const state = await scanWebsite()
    return NextResponse.json(state ? { pages: state.pages, proposed: Boolean(state.proposal) } : { skipped: 'no website set' })
  } catch (error) {
    console.error('Website cron failed:', error)
    return NextResponse.json({ error: 'Website check failed' }, { status: 500 })
  }
}
