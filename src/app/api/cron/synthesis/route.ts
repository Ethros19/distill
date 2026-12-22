import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { inputs, signals as signalsTable, syntheses } from '@/lib/schema'
import { runSynthesis } from '@/lib/synthesis'
import { renderDigest, digestToHtml } from '@/lib/digest'
import { sendDigestEmail } from '@/lib/email'
import { pollAllDueFeeds } from '@/lib/feed-poller'
import { workTitle } from '@/lib/related-work'
import { eq, inArray } from 'drizzle-orm'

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

    // Query full signal records for digest rendering
    const signalRows = await db
      .select()
      .from(signalsTable)
      .where(eq(signalsTable.synthesisId, result.synthesisId))

    // Work already in hand, by title
    const workIds = signalRows.flatMap((row) => row.relatedWork ?? [])
    const workRows =
      workIds.length > 0
        ? await db.select({ id: inputs.id, rawContent: inputs.rawContent }).from(inputs).where(inArray(inputs.id, workIds))
        : []
    const workTitles = new Map(workRows.map((row) => [row.id, workTitle(row.rawContent)]))

    // Map DB signal rows to LLMSignal format for renderDigest
    const llmSignals = signalRows.map((row) => ({
      statement: row.statement,
      reasoning: row.reasoning,
      evidence: row.evidence,
      suggested_action: row.suggestedAction ?? '',
      themes: row.themes ?? [],
      strength: row.strength,
      related_work: (row.relatedWork ?? []).flatMap((id) => workTitles.get(id) ?? []),
      // Account weighting, only when known accounts are behind the evidence
      ...(row.accountCount > 0
        ? { account_count: row.accountCount, arr_total: Number(row.arrTotal), impact_score: row.impactScore }
        : {}),
    }))

    // Calculate period from synthesis record dates
    const [synthesisRecord] = await db
      .select()
      .from(syntheses)
      .where(eq(syntheses.id, result.synthesisId))

    // renderDigest produces a signal-listing format for the email only.
    // The AI-generated cross-stream narrative is already stored in
    // digestMarkdown by runSynthesis → generateNarrative. Do NOT overwrite it.
    const emailMarkdown = renderDigest(
      llmSignals,
      synthesisRecord.periodStart,
      synthesisRecord.periodEnd,
      result.inputCount,
    )

    const html = digestToHtml(emailMarkdown)

    const emailResult = await sendDigestEmail({
      html,
      periodStart: synthesisRecord.periodStart,
      periodEnd: synthesisRecord.periodEnd,
      signalCount: result.signalCount,
    })

    return NextResponse.json({
      status: 'completed',
      synthesisId: result.synthesisId,
      inputCount: result.inputCount,
      signalCount: result.signalCount,
      digestSent: emailResult.sent,
      recipients: emailResult.recipients,
      ...(emailResult.error ? { digestError: emailResult.error } : {}),
    }, { status: emailResult.error ? 500 : 200 })
  } catch (error) {
    console.error('Weekly cron failed:', error)
    return NextResponse.json({
      status: 'error',
      error: error instanceof Error ? error.message : 'Unknown error',
    }, { status: 500 })
  }
}
