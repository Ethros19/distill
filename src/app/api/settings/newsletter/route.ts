import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getAccess } from '@/lib/auth'
import { LoadedIssueSchema } from '@/lib/issue-file'
import { NewsletterError, addReaders, approveDraft, changePicture, changeTopicPicture, chooseFormat, chooseList, cutStory, draftLatest, dropNext, findTopics, loadIssue, orderStories, removeReader, renameReader, rewriteLatest, rewriteOpening, saveTake, saveTopicWords, testDraft, writeTopic } from '@/lib/newsletter'
import { TAKE_MAX } from '@/lib/newsletter-page'
import { isPhoto } from '@/lib/page-store'
import { setHeadshot } from '@/lib/people'
import { hasRole } from '@/lib/permissions'
import { PICTURE_ID } from '@/lib/product-picture'
import { STRATEGY_MAX } from '@/lib/strategy'
import { redraftStrategy } from '@/lib/strategy-redraft'
import { saveStrategy } from '@/lib/strategy-settings'
import { FORMATS, TOPIC_MAX, TopicWordsSchema } from '@/lib/topic-issue'

/** Writing about one story in depth takes a few minutes */
export const maxDuration = 300

const Name = z.string().trim().max(100).default('')
/** The version of the issue that was changed */
const Was = z.string().min(1).max(40)
const Reader = z.object({ email: z.string().trim().pipe(z.email('Check the email address.')), firstName: Name, lastName: Name })

const Schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('draft') }),
  z.object({ action: z.literal('strategy'), strategy: z.string().trim().max(STRATEGY_MAX) }),
  // Answers with a better version, and saves nothing
  z.object({ action: z.literal('redraft'), strategy: z.string().trim().min(1).max(STRATEGY_MAX) }),
  z.object({ action: z.literal('rewrite') }),
  z.object({ action: z.literal('picture'), story: z.number().int().min(0).max(50), title: z.string().min(1).max(1000), change: z.union([z.enum(['draw', 'remove']), z.object({ photo: z.string().regex(PICTURE_ID) })]) }),
  z.object({ action: z.literal('order'), titles: z.array(z.string().min(1).max(1000)).min(1).max(50) }),
  z.object({ action: z.literal('cut'), story: z.number().int().min(1).max(50), title: z.string().min(1).max(1000), out: z.boolean() }),
  z.object({ action: z.literal('opening') }),
  z.object({ action: z.literal('format'), format: z.enum(FORMATS) }),
  z.object({ action: z.literal('topics') }),
  z.object({ action: z.literal('write'), topic: z.string().trim().min(3).max(TOPIC_MAX), articles: z.array(z.uuid()).max(10).default([]) }),
  z.object({ action: z.literal('words'), words: TopicWordsSchema, was: Was }),
  z.object({ action: z.literal('topic-picture'), change: z.union([z.enum(['draw', 'remove']), z.object({ photo: z.string().regex(PICTURE_ID), alt: z.string().trim().max(300).default('') })]), was: Was }),
  z.object({ action: z.literal('load'), issue: LoadedIssueSchema }),
  z.object({ action: z.literal('drop-next') }),
  z.object({ action: z.literal('take'), heading: z.string().trim().max(120).default(''), take: z.string().trim().max(TAKE_MAX), by: z.object({ id: z.string().min(1).max(100), name: Name }).nullable().default(null) }),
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
  z.object({ action: z.literal('test'), to: z.array(z.string().trim().pipe(z.email('Check the email addresses.'))).min(1, 'Enter an email address.').max(5, 'Send a test to 5 people at most.') }),
  z.object({ action: z.literal('send'), version: z.string().length(64), at: z.iso.datetime().optional() }),
])

/** Make or refresh the draft, change its readers, or approve it */
export async function POST(request: NextRequest) {
  const access = await getAccess(request.headers)
  if (!access || !hasRole(access.role, 'contentAdmin')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const parsed = Schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    const [issue] = parsed.error.issues
    if (issue.path[0] === 'to' || issue.path[0] === 'words' || issue.path[0] === 'issue') return NextResponse.json({ error: issue.message }, { status: 422 })
    return NextResponse.json({ error: issue.path[0] === 'readers' && issue.path.at(-1) !== 'firstName' && issue.path.at(-1) !== 'lastName' ? issue.message : 'Reload the page and try again.' }, { status: 422 })
  }
  const body = parsed.data
  if (body.action === 'send' && body.at && Date.parse(body.at) < Date.now()) {
    return NextResponse.json({ error: 'Choose a time in the future.' }, { status: 422 })
  }
  try {
    if (body.action === 'redraft') return NextResponse.json(await redraftStrategy(body.strategy))
    if (body.action === 'test') return NextResponse.json({ sent: await testDraft(body.to, request.nextUrl.origin) })
    if (body.action === 'load') return NextResponse.json({ when: await loadIssue(body.issue, access.userId, request.nextUrl.origin) })
    if (body.action === 'draft') await draftLatest(request.nextUrl.origin)
    else if (body.action === 'strategy') await saveStrategy(body.strategy)
    else if (body.action === 'rewrite') await rewriteLatest(request.nextUrl.origin)
    else if (body.action === 'picture') await changePicture(body.story, body.title, body.change)
    else if (body.action === 'order') await orderStories(body.titles)
    else if (body.action === 'cut') await cutStory(body.story, body.title, body.out)
    else if (body.action === 'opening') await rewriteOpening(request.nextUrl.origin)
    else if (body.action === 'take') await saveTake(body.take, request.nextUrl.origin, body.by, body.heading)
    else if (body.action === 'format') await chooseFormat(body.format, request.nextUrl.origin)
    else if (body.action === 'topics') await findTopics()
    else if (body.action === 'write') await writeTopic(body.topic, body.articles, request.nextUrl.origin)
    else if (body.action === 'words') await saveTopicWords(body.words, body.was, request.nextUrl.origin)
    else if (body.action === 'topic-picture') await changeTopicPicture(body.change, body.was, request.nextUrl.origin)
    else if (body.action === 'drop-next') await dropNext()
    else if (body.action === 'headshot') {
      const id = await setHeadshot(body.id, body.photo)
      if (body.photo && !id) return NextResponse.json({ error: 'Use a JPG or PNG picture.' }, { status: 422 })
    }
    else if (body.action === 'list') await chooseList(body.listId)
    else if (body.action === 'add') await addReaders(body.readers)
    else if (body.action === 'rename') await renameReader(body.reader)
    else if (body.action === 'remove') await removeReader(body.email)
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
