import { NextRequest, NextResponse } from 'next/server'
import { hasBearer } from '@/lib/cron-auth'
import { db } from '@/lib/db'
import { inputs } from '@/lib/schema'
import { structureNow } from '@/lib/structure-later'
import { desc, eq } from 'drizzle-orm'
import { cleanExpiredSessions } from '@/lib/auth'
import { listExtras } from '@/lib/extra-issues'
import { syncPage } from '@/lib/newsletter'
import { cleanSignUps } from '@/lib/sign-up'

export const maxDuration = 300

export async function GET(request: NextRequest) {
  if (!hasBearer(request, process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // Apart from the rest, so neither can stop the other
  await Promise.all([syncPage(), listExtras(), cleanSignUps()]).catch((error) => console.error('[news] daily update failed:', error))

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

    const { done, failed } = await structureNow(
      unprocessed.map((r) => ({
        id: r.id,
        content: r.rawContent,
        source: r.source,
        contributor: r.contributor,
        keepStream: r.stream !== null,
      })),
    )

    // Cleanup: expired sessions and sign-in codes
    await cleanExpiredSessions()

    return NextResponse.json({ processed: done, failed, total: unprocessed.length })
  } catch (error) {
    console.error('Daily cron failed:', error)
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}
