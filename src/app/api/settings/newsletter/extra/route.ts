import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getAccess } from '@/lib/auth'
import { approveExtra, changeExtraPicture, changeExtraSeries, deleteExtra, draftExtra, loadExtra, nameExtra, saveExtraTake, saveExtraWords, startBlank, startExtra, testExtra, writeExtra, writeExtraTrends } from '@/lib/extra-issues'
import { LABEL_MAX } from '@/lib/extra-label'
import { markEdit } from '@/lib/last-edit'
import { NewsletterError } from '@/lib/newsletter'
import { DraftAction, LoadAction, SendAction, SeriesAction, TakeAction, TestAction, TopicPictureAction, WordsAction, problemWith } from '@/lib/newsletter-actions'
import { hasRole } from '@/lib/permissions'
import { isQuarter } from '@/lib/quarter'
import { TOPIC_MAX } from '@/lib/topic-issue'

/** Writing about one story in depth takes a few minutes */
export const maxDuration = 300

const id = { id: z.uuid() }
const Label = z.string().trim().min(1, 'Give the issue a title.').max(LABEL_MAX)

const Schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start'), label: Label }),
  z.object({ action: z.literal('label'), ...id, label: Label }),
  z.object({ action: z.literal('blank'), ...id }),
  z.object({ action: z.literal('write'), ...id, topic: z.string().trim().min(3, 'Enter a topic.').max(TOPIC_MAX) }),
  z.object({ action: z.literal('trends'), ...id, quarter: z.string().refine(isQuarter, 'Choose a quarter.') }),
  z.object({ action: z.literal('delete'), ...id }),
  LoadAction.extend(id),
  WordsAction.extend(id),
  SeriesAction.extend(id),
  TopicPictureAction.extend(id),
  TakeAction.extend(id),
  DraftAction.extend(id),
  TestAction.extend(id),
  SendAction.extend(id),
])

/** What a person changes in the issue. Distill writes the others. */
const BY_HAND = ['label', 'blank', 'load', 'words', 'series', 'topic-picture', 'take']

/** Start, change, test, approve or delete an issue beside the weekly one */
export async function POST(request: NextRequest) {
  const access = await getAccess(request.headers)
  if (!access || !hasRole(access.role, 'contentAdmin')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const parsed = Schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: problemWith(parsed.error) }, { status: 422 })
  const body = parsed.data
  if (body.action === 'send' && body.at && Date.parse(body.at) < Date.now()) {
    return NextResponse.json({ error: 'Choose a time in the future.' }, { status: 422 })
  }
  const { origin } = request.nextUrl
  try {
    switch (body.action) {
      case 'start':
        return NextResponse.json({ id: await startExtra(body.label) })
      case 'test':
        return NextResponse.json({ sent: await testExtra(body.id, body.to, origin) })
      case 'label':
        await nameExtra(body.id, body.label, origin)
        break
      case 'blank':
        await startBlank(body.id)
        break
      case 'write':
        await writeExtra(body.id, body.topic, origin)
        break
      case 'trends':
        await writeExtraTrends(body.id, body.quarter, origin)
        break
      case 'load':
        await loadExtra(body.id, body.issue, access.userId, origin)
        break
      case 'words':
        await saveExtraWords(body.id, body.words, body.was, origin)
        break
      case 'series':
        await changeExtraSeries(body.id, body.series, body.was, origin)
        break
      case 'topic-picture':
        await changeExtraPicture(body.id, body.change, body.was, origin)
        break
      case 'take':
        await saveExtraTake(body.id, body.take, origin, body.by, body.heading)
        break
      case 'draft':
        await draftExtra(body.id, origin)
        break
      case 'delete':
        await deleteExtra(body.id)
        break
      case 'send':
        await approveExtra(body.id, body.version, body.at)
        console.log(`[extra issue] approved by user ${access.userId}`)
    }
    if (BY_HAND.includes(body.action)) await markEdit(body.id, access.userId)
    else if (body.action === 'write' || body.action === 'trends') await markEdit(body.id, null)
    return NextResponse.json({ ok: true })
  } catch (error) {
    if (error instanceof NewsletterError) return NextResponse.json({ error: error.message }, { status: 409 })
    console.error('[extra issue]', error)
    return NextResponse.json({ error: 'Something went wrong. Try again.' }, { status: 500 })
  }
}
