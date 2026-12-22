import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { FIRST_NAME, NO_NAME, UNSUBSCRIBE } from '@/lib/digest'
import { EDITIONS } from '@/lib/editions'
import { EmailDesignSchema } from '@/lib/email-design'
import { buildLatest } from '@/lib/weekly-email'

const Schema = z.object({ edition: z.enum(EDITIONS), design: EmailDesignSchema })

/** The email as it would look with settings that may not be saved yet */
export async function POST(request: NextRequest) {
  const parsed = Schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    const { path, message } = parsed.error.issues[0]
    return NextResponse.json({ error: message, field: path.slice(1).join('.') }, { status: 422 })
  }
  const { subject, html, fromName, sample } = await buildLatest(parsed.data.edition, parsed.data.design, request.nextUrl.origin)
  return NextResponse.json({ subject, fromName: fromName ?? null, sample, html: html.replaceAll(FIRST_NAME, NO_NAME).replaceAll(UNSUBSCRIBE, '#') })
}
