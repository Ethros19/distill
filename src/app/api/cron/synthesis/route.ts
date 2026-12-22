import { NextRequest, NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { syntheses } from '@/lib/schema'
import { runSynthesis } from '@/lib/synthesis'
import { sendDigestEmail } from '@/lib/email'
import { pollAllDueFeeds } from '@/lib/feed-poller'
import { buildLetters } from '@/lib/weekly-email'

export const maxDuration = 300

/** Weekly: synthesize the last 7 days and email the digest. Failures return a 500 so they show up in Vercel. */
export async function GET(request: NextRequest) {
  const authHeader = request.headers.get('authorization')
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    // Poll all enabled feeds before synthesis so we have the latest articles
    const feedResult = await pollAllDueFeeds()
    console.log(`Feed poll: ${feedResult.newItems} new items from ${feedResult.feedsPolled} feeds`)

    const result = await runSynthesis({ trigger: 'cron' })

    if (result.status === 'skipped') {
      return NextResponse.json({
        status: 'skipped',
        reason: result.reason,
        inputCount: 0,
        signalCount: 0,
        digestSent: false,
      })
    }

    const [run] = await db.select().from(syntheses).where(eq(syntheses.id, result.synthesisId))
    const { origin } = request.nextUrl
    const emailResult = await sendDigestEmail({ ...(await buildLetters(run, origin)), origin })
    // News came in but the newsletter couldn't be written: that is a failure, not a quiet week
    const digestError = [
      emailResult.error,
      run.overview?.newsletter === null ? "The newsletter couldn't be written, so nobody got it" : null,
    ].filter(Boolean).join('; ')

    return NextResponse.json({
      status: 'completed',
      synthesisId: result.synthesisId,
      inputCount: result.inputCount,
      signalCount: result.signalCount,
      digestSent: emailResult.sent,
      recipients: emailResult.recipients,
      ...(digestError ? { digestError } : {}),
    }, { status: digestError ? 500 : 200 })
  } catch (error) {
    console.error('Weekly cron failed:', error)
    return NextResponse.json({
      status: 'error',
      error: error instanceof Error ? error.message : 'Unknown error',
    }, { status: 500 })
  }
}
