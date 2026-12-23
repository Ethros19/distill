import { NextRequest, NextResponse } from 'next/server'
import { desc, eq, gte, ne } from 'drizzle-orm'
import { hasBearer } from '@/lib/cron-auth'
import { db } from '@/lib/db'
import { sendDigestEmail } from '@/lib/email'
import { settings, syntheses } from '@/lib/schema'
import { isSendHour } from '@/lib/send-time'
import { buildLetters } from '@/lib/weekly-email'

export const maxDuration = 300

const SENT = 'signals_sent'
/** Back to the start of Monday, so last week's is never sent again */
const RECENT_MS = 36 * 60 * 60 * 1000

/**
 * Weekly: email Signals the day after the synthesis, so there is time to look it over.
 * Vercel only knows UTC, so this is called at both hours that can be the right one.
 */
export async function GET(request: NextRequest) {
  if (!hasBearer(request, process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const now = new Date()
  if (!isSendHour(now)) return NextResponse.json({ status: 'skipped', reason: 'not the hour' })

  try {
    const [run] = await db.select().from(syntheses).where(gte(syntheses.createdAt, new Date(now.getTime() - RECENT_MS))).orderBy(desc(syntheses.createdAt)).limit(1)
    if (!run) return NextResponse.json({ status: 'skipped', reason: 'no synthesis this week' })

    const { origin } = request.nextUrl
    const { signals } = await buildLetters(run, origin)
    // Claimed in one step, because a job can be called twice
    const claimed = await db
      .insert(settings)
      .values({ key: SENT, value: run.id })
      .onConflictDoUpdate({ target: settings.key, set: { value: run.id, updatedAt: now }, setWhere: ne(settings.value, run.id) })
      .returning({ key: settings.key })
    if (claimed.length === 0) return NextResponse.json({ status: 'skipped', reason: 'already sent' })

    const { sent, recipients, error } = await sendDigestEmail({ signals, origin })
    // Nobody got it, so another try is safe
    if (error && recipients.length === 0) await db.delete(settings).where(eq(settings.key, SENT))
    return NextResponse.json({ status: 'completed', synthesisId: run.id, sent, recipients, ...(error ? { error } : {}) }, { status: error ? 500 : 200 })
  } catch (error) {
    console.error('Signals email failed:', error)
    return NextResponse.json({ status: 'error', error: 'Internal error' }, { status: 500 })
  }
}
