import { NextRequest, NextResponse } from 'next/server'
import { applyFix, FixError } from '@/lib/source-doctor/fixes'
import { markFindingFixed } from '@/lib/source-doctor/run'
import type { FixAction } from '@/lib/source-doctor/types'

export const maxDuration = 300

/** A record, so a new action that is missing here doesn't compile */
const ACTIONS: Record<FixAction, true> = {
  retry_unprocessed: true,
  repoll_feed: true,
  update_feed_url: true,
  enable_feed: true,
  keep_feed_off: true,
  keep_quiet_feed: true,
  disable_feed: true,
  remove_feed: true,
  granola_sync: true,
  granola_remove_missing_folders: true,
  resend_enable_webhook: true,
  remove_undecryptable_secret: true,
}

export async function POST(request: NextRequest) {
  let body: { action?: unknown; params?: unknown; findingId?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const { action, params, findingId } = body
  if (typeof action !== 'string' || !Object.hasOwn(ACTIONS, action)) {
    return NextResponse.json({ error: 'Unknown fix' }, { status: 422 })
  }
  if (
    params !== undefined &&
    (typeof params !== 'object' || params === null || Object.values(params).some((v) => typeof v !== 'string'))
  ) {
    return NextResponse.json({ error: 'params must be an object of strings' }, { status: 422 })
  }

  try {
    const result = await applyFix(action as FixAction, params as Record<string, string> | undefined)
    if (result.ok && typeof findingId === 'string') await markFindingFixed(findingId, result.message)
    return NextResponse.json(result)
  } catch (error) {
    if (error instanceof FixError) return NextResponse.json({ error: error.message }, { status: 422 })
    console.error('Source doctor fix failed:', error)
    return NextResponse.json({ error: 'The fix failed to run' }, { status: 500 })
  }
}
