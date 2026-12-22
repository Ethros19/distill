import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getAccess } from '@/lib/auth'
import { NewsletterError, approveDraft, chooseList, draftLatest } from '@/lib/newsletter'
import { hasRole } from '@/lib/permissions'

export const maxDuration = 60

const Schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('draft') }),
  // Null makes a new list
  z.object({ action: z.literal('list'), listId: z.string().min(1).max(100).nullable() }),
  z.object({ action: z.literal('send'), version: z.string().length(64), at: z.iso.datetime().optional() }),
])

/** Make or refresh the draft, choose its list, or approve it */
export async function POST(request: NextRequest) {
  const access = await getAccess(request.headers)
  if (!access || !hasRole(access.role, 'contentAdmin')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const parsed = Schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Reload the page and try again.' }, { status: 422 })
  const body = parsed.data
  if (body.action === 'send' && body.at && Date.parse(body.at) < Date.now()) {
    return NextResponse.json({ error: 'Choose a time in the future.' }, { status: 422 })
  }
  try {
    if (body.action === 'draft') await draftLatest(request.nextUrl.origin)
    else if (body.action === 'list') await chooseList(body.listId)
    else {
      await approveDraft(body.version, body.at)
      console.log(`[newsletter] approved by user ${access.userId}`)
    }
    return NextResponse.json({ ok: true })
  } catch (error) {
    if (error instanceof NewsletterError) return NextResponse.json({ error: error.message }, { status: 409 })
    console.error('[newsletter]', error)
    return NextResponse.json({ error: 'Something went wrong. Try again.' }, { status: 500 })
  }
}
