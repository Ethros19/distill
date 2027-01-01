import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getAccess } from '@/lib/auth'
import { moveDrafts, rewrite } from '@/lib/articles'
import { markEdit } from '@/lib/last-edit'
import { NewsletterError, addReaders, approveDraft, changePicture, chooseList, currentWeek, cutStory, draftLatest, orderStories, removeReader, renameReader, rewriteOpening, saveTake, testDraft } from '@/lib/newsletter'
import { DraftAction, PersonName, SendAction, TakeAction, TestAction, problemWith } from '@/lib/newsletter-actions'
import { draftRun, isPhoto } from '@/lib/page-store'
import { setHeadshot } from '@/lib/people'
import { hasRole } from '@/lib/permissions'
import { PICTURE_ID } from '@/lib/product-picture'
import { STRATEGY_MAX } from '@/lib/strategy'
import { redraftStrategy } from '@/lib/strategy-redraft'
import { saveStrategy } from '@/lib/strategy-settings'

/** Writing an article again takes a few minutes */
export const maxDuration = 300

const Reader = z.object({ email: z.string().trim().pipe(z.email('Check the email address.')), firstName: PersonName, lastName: PersonName })

const Schema = z.discriminatedUnion('action', [
  DraftAction,
  z.object({ action: z.literal('strategy'), strategy: z.string().trim().max(STRATEGY_MAX) }),
  // Answers with a better version, and saves nothing
  z.object({ action: z.literal('redraft'), strategy: z.string().trim().min(1).max(STRATEGY_MAX) }),
  z.object({ action: z.literal('rewrite') }),
  z.object({ action: z.literal('picture'), story: z.number().int().min(0).max(50), title: z.string().min(1).max(1000), change: z.union([z.enum(['draw', 'remove']), z.object({ photo: z.string().regex(PICTURE_ID) })]) }),
  z.object({ action: z.literal('order'), titles: z.array(z.string().min(1).max(1000)).min(1).max(50) }),
  z.object({ action: z.literal('cut'), story: z.number().int().min(1).max(50), title: z.string().min(1).max(1000), out: z.boolean() }),
  z.object({ action: z.literal('opening') }),
  TakeAction,
  z.object({ action: z.literal('headshot'), id: z.string().min(1).max(100), photo: z.string().refine(isPhoto).nullable() }),
  // Null makes a new list
  z.object({ action: z.literal('list'), listId: z.string().min(1).max(100).nullable() }),
  z.object({
    action: z.literal('add'),
    // Each person takes a couple of requests to Resend, so longer lists are imported there
    readers: z.array(Reader).min(1, 'Enter an email address.').max(50, 'Add 50 people at a time at most. For more, import them in Resend.'),
  }),
  z.object({ action: z.literal('rename'), reader: Reader }),
  z.object({ action: z.literal('remove'), email: z.email() }),
  TestAction,
  SendAction,
])

/** What a person changes in the survey */
const BY_HAND = ['picture', 'order', 'cut']

/** The survey of the news: make or refresh its draft, change it, or approve it. Also the newsletter's readers and tone. Articles are in articles/route.ts. */
export async function POST(request: NextRequest) {
  const access = await getAccess(request.headers)
  if (!access || !hasRole(access.role, 'contentAdmin')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const parsed = Schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    const [issue] = parsed.error.issues
    return NextResponse.json({ error: issue.path[0] === 'readers' && issue.path.at(-1) !== 'firstName' && issue.path.at(-1) !== 'lastName' ? issue.message : problemWith(parsed.error) }, { status: 422 })
  }
  const body = parsed.data
  if (body.action === 'send' && body.at && Date.parse(body.at) < Date.now()) {
    return NextResponse.json({ error: 'Choose a time in the future.' }, { status: 422 })
  }
  try {
    if (body.action === 'redraft') return NextResponse.json(await redraftStrategy(body.strategy))
    if (body.action === 'test') return NextResponse.json({ sent: await testDraft(body.to, request.nextUrl.origin) })
    if (body.action === 'rewrite') {
      const article = await rewrite(request.nextUrl.origin)
      await markEdit(article ?? currentWeek, null)
      return NextResponse.json({ ok: true })
    }
    if (body.action === 'draft') await draftLatest(request.nextUrl.origin)
    else if (body.action === 'strategy') await saveStrategy(body.strategy)
    else if (body.action === 'picture') await changePicture(body.story, body.title, body.change)
    else if (body.action === 'order') await orderStories(body.titles)
    else if (body.action === 'cut') await cutStory(body.story, body.title, body.out)
    else if (body.action === 'opening') await rewriteOpening(request.nextUrl.origin)
    else if (body.action === 'take') await saveTake(body.take, request.nextUrl.origin, body.by, body.heading)
    else if (body.action === 'headshot') {
      const id = await setHeadshot(body.id, body.photo)
      if (body.photo && !id) return NextResponse.json({ error: 'Use a JPG or PNG picture.' }, { status: 422 })
    } else if (body.action === 'list') {
      await chooseList(body.listId)
      await moveDrafts()
    } else if (body.action === 'add') await addReaders(body.readers)
    else if (body.action === 'rename') await renameReader(body.reader)
    else if (body.action === 'remove') await removeReader(body.email)
    else {
      await approveDraft(body.version, body.at)
      console.log(`[newsletter] approved by user ${access.userId}`)
    }
    // A take goes in the draft that is waiting, even when a newer week has been written since
    if (body.action === 'take') await markEdit(async () => (await draftRun()) ?? currentWeek(), access.userId)
    else if (BY_HAND.includes(body.action)) await markEdit(currentWeek, access.userId)
    else if (body.action === 'opening') await markEdit(currentWeek, null)
    return NextResponse.json({ ok: true })
  } catch (error) {
    if (error instanceof NewsletterError) return NextResponse.json({ error: error.message }, { status: 409 })
    console.error('[newsletter]', error)
    return NextResponse.json({ error: 'Something went wrong. Try again.' }, { status: 500 })
  }
}
