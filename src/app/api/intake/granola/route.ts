import { NextResponse } from 'next/server'
import { isGranolaConfigured, syncGranolaNotes } from '@/lib/granola'

export const maxDuration = 300

/** Manual "Sync now" from the dashboard (session-protected by middleware). */
export async function POST() {
  if (!(await isGranolaConfigured())) {
    return NextResponse.json(
      { error: 'Granola is not connected. Add an API key on the Sources page.' },
      { status: 400 },
    )
  }

  try {
    return NextResponse.json(await syncGranolaNotes())
  } catch (error) {
    console.error('Granola sync failed:', error)
    const message = error instanceof Error ? error.message : 'Sync failed'
    return NextResponse.json({ error: message }, { status: 502 })
  }
}
