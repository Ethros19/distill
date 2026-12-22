import { NextRequest, NextResponse } from 'next/server'
import { inArray } from 'drizzle-orm'
import { z } from 'zod'
import { appUrl } from '@/lib/app-url'
import { getAccess } from '@/lib/auth'
import { authUsers } from '@/lib/auth-schema'
import { db } from '@/lib/db'
import { EDITIONS } from '@/lib/editions'
import { EmailDesignSchema } from '@/lib/email-design'
import { sendTestEmail } from '@/lib/email'
import { hasRole } from '@/lib/permissions'
import { buildLatest } from '@/lib/weekly-email'

const Schema = z.object({
  edition: z.enum([...EDITIONS, 'both']),
  to: z.array(z.string().trim().toLowerCase().pipe(z.email('Check the email addresses.'))).min(1, 'Enter an email address.').max(5, 'Send a test to 5 people at most.'),
  design: EmailDesignSchema,
})

/** Send a test with the settings on screen. Nobody on the weekly list gets it. */
export async function POST(request: NextRequest) {
  const access = await getAccess(request.headers)
  if (!access || !hasRole(access.role, 'contentAdmin')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const parsed = Schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 422 })

  const { edition, design } = parsed.data
  const to = [...new Set(parsed.data.to)]
  const editions = edition === 'both' ? EDITIONS : [edition]
  // A typing mistake must not send customer details to a stranger
  if (editions.includes('signals')) {
    const known = await db.select({ email: authUsers.email }).from(authUsers).where(inArray(authUsers.email, to))
    const strangers = to.filter((email) => !known.some((k) => k.email === email))
    if (strangers.length > 0) {
      return NextResponse.json({ error: `Signals is private, so tests only go to people who can sign in. Not on that list: ${strangers.join(', ')}` }, { status: 422 })
    }
  }

  const base = appUrl() ?? request.nextUrl.origin
  const letters = await Promise.all(editions.map((e) => buildLatest(e, design, base)))
  const { recipients, error } = await sendTestEmail(letters, to, base)
  if (error) return NextResponse.json({ error: `Not everything was sent: ${error}` }, { status: 502 })
  return NextResponse.json({ sent: recipients.length })
}
