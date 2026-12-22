import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { inputs, signals as signalsTable, syntheses } from '@/lib/schema'
import { runSynthesis } from '@/lib/synthesis'
import { getWorkspaceProfile } from '@/lib/company-config'
import { digestToHtml, renderDigest, renderNewsletter } from '@/lib/digest'
import { sendDigestEmail } from '@/lib/email'
import { pollAllDueFeeds } from '@/lib/feed-poller'
import { workTitle } from '@/lib/related-work'
import { NEWS_SOURCES } from '@/lib/source-roles'
import type { Newsletter } from '@/lib/overview'
import { eq, inArray } from 'drizzle-orm'

export const maxDuration = 300

/** Published pages behind the newsletter. Anything without one, such as an email, is left out. */
async function publicLinks(newsletter: Newsletter): Promise<Map<string, { url: string; label: string }>> {
  const ids = [...new Set([...newsletter.items, ...newsletter.also].flatMap((story) => story.market))]
  if (ids.length === 0) return new Map()
  const rows = await db
    .select({ id: inputs.id, source: inputs.source, feedUrl: inputs.feedUrl })
    .from(inputs)
    .where(inArray(inputs.id, ids))
  return new Map(
    rows.flatMap(({ id, source, feedUrl }) => {
      if (!NEWS_SOURCES.includes(source) || !feedUrl || !/^https?:\/\//.test(feedUrl) || !URL.canParse(feedUrl)) return []
      return [[id, { url: feedUrl, label: new URL(feedUrl).hostname.replace(/^www\./, '') }] as const]
    }),
  )
}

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

    const { overview, digestMarkdown, periodStart, periodEnd } = synthesisRecord
    const signalsEmail = digestToHtml(
      renderDigest(llmSignals, periodStart, periodEnd, result.inputCount, overview ? digestMarkdown : null),
    )

    // A week without market news has no newsletter
    const newsletter = overview?.newsletter
    const { companyName } = await getWorkspaceProfile()

    const emailResult = await sendDigestEmail({
      signals: { subject: `Distill Weekly Signals: ${result.signalCount} signals`, html: signalsEmail },
      newsletter: newsletter
        ? {
            subject: newsletter.headline,
            html: digestToHtml(renderNewsletter(newsletter, periodStart, periodEnd, await publicLinks(newsletter))),
            fromName: companyName,
          }
        : null,
      periodStart,
      periodEnd,
      origin: request.nextUrl.origin,
    })
    // News came in but the newsletter couldn't be written: that is a failure, not a quiet week
    const digestError = [
      emailResult.error,
      newsletter === null ? "The newsletter couldn't be written, so nobody got it" : null,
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
