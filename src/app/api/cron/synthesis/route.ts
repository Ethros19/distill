import { NextRequest, NextResponse } from 'next/server'
import { hasBearer } from '@/lib/cron-auth'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { syntheses } from '@/lib/schema'
import { runSynthesis } from '@/lib/synthesis'
import { askForArticle } from '@/lib/article-rounds'
import { passLead, waitingLead } from '@/lib/articles'
import { prepareNewsletter } from '@/lib/newsletter'
import { moveOldIssues } from '@/lib/old-issues'
import { pollAllDueFeeds } from '@/lib/feed-poller'
import { sendWeeklySignals } from '@/lib/send-signals'
import { needsTopic } from '@/lib/topic-issue'
import { buildLetters, getEmailDesign } from '@/lib/weekly-email'
import { isIssueWeek } from '@/lib/send-time'

export const maxDuration = 300

/** Weekly: synthesize the last 7 days and email Signals to the team. In a week with an issue, also draft the newsletter, or ask for its article. It only goes out when someone approves it. Failures return a 500 so they show up in Vercel. */
export async function GET(request: NextRequest) {
  if (!hasBearer(request, process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    // Poll all enabled feeds before synthesis so we have the latest articles
    const feedResult = await pollAllDueFeeds()
    console.log(`Feed poll: ${feedResult.newItems} new items from ${feedResult.feedsPolled} feeds`)

    await moveOldIssues()
    const result = await runSynthesis({ trigger: 'cron' })

    if (result.status === 'skipped') {
      return NextResponse.json({
        status: 'skipped',
        reason: result.reason,
        inputCount: 0,
        signalCount: 0,
      })
    }

    const [run] = await db.select().from(syntheses).where(eq(syntheses.id, result.synthesisId))
    const { origin } = request.nextUrl
    const [letters, { newsletter: rhythm }] = await Promise.all([buildLetters(run, origin), getEmailDesign()])
    // An article that someone chose goes before a survey of the news. The signals still go out when that can't be told.
    const lead = isIssueWeek(run.periodEnd, rhythm) ? await waitingLead().catch((error) => {
      console.error('[newsletter] no telling whether an article leads it:', error)
      return null
    }) : null
    // Signals goes out now. The newsletter is only a draft: someone reads it and sends it. Neither can stop the other.
    const [signals, newsletter] = await Promise.all([
      sendWeeklySignals(letters.signals, origin),
      lead || needsTopic(run.overview?.newsletter) ? askForArticle(run, origin) : letters.newsletter ? passLead().then(() => prepareNewsletter(run, letters.newsletter!, origin)) : null,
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
