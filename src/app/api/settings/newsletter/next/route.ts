import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getAccess } from '@/lib/auth'
import { markEdit } from '@/lib/last-edit'
import { NewsletterError } from '@/lib/newsletter'
import { SeriesAction, TakeAction, TopicPictureAction, WordsAction, problemWith } from '@/lib/newsletter-actions'
import { NEXT_ID } from '@/lib/next-id'
import { changeNextPicture, changeNextSeries, saveNextTake, saveNextWords } from '@/lib/next-issue'
import { hasRole } from '@/lib/permissions'

/** Drawing a picture takes a while */
export const maxDuration = 120

const Schema = z.discriminatedUnion('action', [WordsAction, SeriesAction, TopicPictureAction, TakeAction])

/** Change the issue that waits for Monday. Nothing here makes a draft or sends anything. */
export async function POST(request: NextRequest) {
  const access = await getAccess(request.headers)
  if (!access || !hasRole(access.role, 'contentAdmin')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const parsed = Schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: problemWith(parsed.error) }, { status: 422 })
  const body = parsed.data
  try {
    if (body.action === 'words') await saveNextWords(body.words, body.was)
    else if (body.action === 'topic-picture') await changeNextPicture(body.change, body.was)
    else if (body.action === 'series') await changeNextSeries(body.series, body.was)
    else await saveNextTake(body.take, body.by, body.heading)
    await markEdit(NEXT_ID, access.userId)
    return NextResponse.json({ ok: true })
  } catch (error) {
    if (error instanceof NewsletterError) return NextResponse.json({ error: error.message }, { status: 409 })
    console.error('[next issue]', error)
    return NextResponse.json({ error: 'Something went wrong. Try again.' }, { status: 500 })
  }
}
