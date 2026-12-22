import { NextRequest, NextResponse } from 'next/server'
import { isGranolaConfigured, syncGranolaNotes } from '@/lib/granola'

export const maxDuration = 300

export async function GET(request: NextRequest) {
  const authHeader = request.headers.get('authorization')
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  if (!(await isGranolaConfigured())) {
    return NextResponse.json({ skipped: 'Granola not connected' })
  }

  try {
    return NextResponse.json(await syncGranolaNotes())
  } catch (error) {
    console.error('Granola cron failed:', error)
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}
