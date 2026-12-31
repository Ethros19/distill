import { NextRequest, NextResponse } from 'next/server'
import { hasBearer } from '@/lib/cron-auth'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { syntheses } from '@/lib/schema'
import { runSynthesis } from '@/lib/synthesis'
import { askForTopic, prepareNewsletter, startWeek } from '@/lib/newsletter'
import { pollAllDueFeeds } from '@/lib/feed-poller'
import { sendWeeklySignals } from '@/lib/send-signals'
import { needsTopic } from '@/lib/topic-issue'
import { buildLetters, getEmailDesign } from '@/lib/weekly-email'
import { isIssueWeek } from '@/lib/send-time'

export const maxDuration = 300

/** Weekly: synthesize the last 7 days and email Signals to the team. In a week with an issue, also draft the newsletter or ask for its topic. It only goes out when someone approves it. Failures return a 500 so they show up in Vercel. */
export async function GET(request: NextRequest) {
  if (!hasBearer(request, process.env.CRON_SECRET)) {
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
      })
    }

    const [written] = await db.select().from(syntheses).where(eq(syntheses.id, result.synthesisId))
    const { origin } = request.nextUrl
    const { newsletter: rhythm } = await getEmailDesign()
    // An issue that is ready waits for its week. The signals still go out when it can't be put in.
    const run = !isIssueWeek(written.periodEnd, rhythm) ? written : await startWeek(written).catch((error) => {
      console.error('[newsletter] the issue that was ready was not put in:', error)
      return written
    })
    const letters = await buildLetters(run, origin)
    // Signals goes out now. The newsletter is only a draft: someone reads it and sends it. Neither can stop the other.
    const [signals, newsletter] = await Promise.all([
      sendWeeklySignals(letters.signals, origin),
      letters.newsletter ? prepareNewsletter(run, letters.newsletter, origin) : needsTopic(run.overview?.newsletter) ? askForTopic(run, origin) : null,
    ])
    // News came in but the newsletter couldn't be written: that is a failure, not a quiet week
    const draftError = [
      newsletter?.error,
      run.overview?.newsletter === null ? "The newsletter couldn't be written, so there is no draft" : null,
    ].filter(Boolean).join('; ')

    return NextResponse.json({
      status: 'completed',
      synthesisId: result.synthesisId,
      inputCount: result.inputCount,
      signalCount: result.signalCount,
      signalsSentTo: signals.recipients.length,
      newsletter: newsletter?.status ?? 'none',
      ...(signals.error ? { signalsError: signals.error } : {}),
      ...(draftError ? { draftError } : {}),
    }, { status: draftError || signals.error ? 500 : 200 })
  } catch (error) {
    console.error('Weekly cron failed:', error)
    return NextResponse.json({
      status: 'error',
      error: error instanceof Error ? error.message : 'Unknown error',
    }, { status: 500 })
  }
}
