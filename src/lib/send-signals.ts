import { eq, ne } from 'drizzle-orm'
import { db } from './db'
import { sendDigestEmail, type SendResult } from './email'
import { settings } from './schema'
import type { Letter } from './weekly-email'

const SENT = 'signals_sent'

/** Email the week's Signals to the team. At most once a day, because Vercel can call a job twice. Never throws. */
export async function sendWeeklySignals(signals: Letter, origin: string, now = new Date()): Promise<SendResult> {
  try {
    const day = now.toISOString().slice(0, 10)
    // Claimed in one step, so two calls at once can't both send
    const claimed = await db
      .insert(settings)
      .values({ key: SENT, value: day })
      .onConflictDoUpdate({ target: settings.key, set: { value: day, updatedAt: now }, setWhere: ne(settings.value, day) })
      .returning({ key: settings.key })
    if (claimed.length === 0) return { sent: false, recipients: [] }

    const result = await sendDigestEmail({ signals, origin })
    // Nobody got it, so another try is safe
    if (result.error && result.recipients.length === 0) await db.delete(settings).where(eq(settings.key, SENT))
    return result
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Unknown error'
    console.error('Signals email failed:', reason)
    return { sent: false, recipients: [], error: reason }
  }
}
