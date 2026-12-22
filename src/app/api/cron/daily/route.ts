import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { inputs } from '@/lib/schema'
import { structureInput } from '@/lib/structurer'
import { getLLMProviderAsync } from '@/lib/llm/provider-factory'
import { desc, eq } from 'drizzle-orm'
import { cleanExpiredSessions } from '@/lib/auth'
import { cleanOldAttempts } from '@/lib/rate-limit'

export async function GET(request: NextRequest) {
  const authHeader = request.headers.get('authorization')
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const unprocessed = await db
      .select()
      .from(inputs)
      .where(eq(inputs.status, 'unprocessed'))
      // Newest first, so a large history import can't hold up today's items
      .orderBy(desc(inputs.createdAt))
      .limit(50)

    if (unprocessed.length === 0) {
      return NextResponse.json({ processed: 0, failed: 0, total: 0 })
    }

    const provider = await getLLMProviderAsync()
    const results = { processed: 0, failed: 0, total: unprocessed.length }

    for (const input of unprocessed) {
      try {
        const structured = await structureInput(
          input.rawContent,
          input.source,
          input.contributor,
          provider,
        )

        // contentHash is the dedup key assigned at intake (for RSS it is the
        // hash of the item URL). Leave it alone: rewriting it with a hash of
        // the raw content collides on the unique index whenever two items
        // share the same text, and the input then stays unprocessed forever.
        await db
          .update(inputs)
          .set({
            summary: structured.summary,
            type: structured.type,
            themes: structured.themes,
            urgency: structured.urgency,
            confidence: structured.confidence,
            isFeedback: structured.is_feedback,
            stream: input.stream ?? structured.stream ?? null,
            status: 'processed',
          })
          .where(eq(inputs.id, input.id))

        results.processed++
      } catch (error) {
        console.error(`Cron: failed to structure input ${input.id}:`, error)
        results.failed++
      }
    }

    // Cleanup: expired sessions and old login attempts
    await cleanExpiredSessions()
    await cleanOldAttempts()

    return NextResponse.json(results)
  } catch (error) {
    console.error('Daily cron failed:', error)
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}
