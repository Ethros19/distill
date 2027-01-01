import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { anotherTopic } from '@/lib/article-rounds'
import { approveArticle, changeArticlePicture, changeSeries, chooseLead, chooseSurvey, deleteArticle, draftArticle, loadArticle, nameEmail, saveArticleTake, saveWords, startBlank, testArticle, writeArticle, writeTrendsArticle } from '@/lib/articles'
import { getAccess } from '@/lib/auth'
import { LABEL_MAX } from '@/lib/email-title'
import { markEdit } from '@/lib/last-edit'
import { NewsletterError, findTopics } from '@/lib/newsletter'
import { DraftAction, LoadAction, SendAction, SeriesAction, TakeAction, TestAction, TopicPictureAction, WordsAction, problemWith } from '@/lib/newsletter-actions'
import { hasRole } from '@/lib/permissions'
import { isQuarter } from '@/lib/quarter'
import { SeriesId } from '@/lib/series'
import { TOPIC_MAX } from '@/lib/topic-issue'

/** Writing about one story in depth takes a few minutes */
export const maxDuration = 300

const id = { id: z.uuid() }
/** The article it replaces. Null for a new one. */
const onto = { id: z.uuid().nullable() }
/** Null for none */
const InSeries = SeriesId.nullish()

const Schema = z.discriminatedUnion('action', [
  // Writing one. Each answers with its id.
  z.object({ action: z.literal('write'), ...onto, topic: z.string().trim().min(3, 'Enter a topic.').max(TOPIC_MAX), articles: z.array(z.uuid()).max(10).default([]), series: InSeries }),
  z.object({ action: z.literal('trends'), ...onto, quarter: z.string().refine(isQuarter, 'Choose a quarter.') }),
  LoadAction.extend(onto),
  z.object({ action: z.literal('blank') }),
  // Ideas to write about. The first answers with one, and saves nothing.
  z.object({ action: z.literal('another-topic'), series: InSeries }),
  z.object({ action: z.literal('topics') }),
  // Changing one
  WordsAction.extend(id),
  SeriesAction.extend(id),
  TopicPictureAction.extend(id),
  TakeAction.extend(id),
  z.object({ action: z.literal('delete'), ...id }),
  // Its email
  z.object({ action: z.literal('lead'), ...id }),
  z.object({ action: z.literal('survey') }),
  z.object({ action: z.literal('label'), ...id, label: z.string().trim().max(LABEL_MAX) }),
  DraftAction.extend(id),
  TestAction.extend(id),
  SendAction.extend(id),
])

/** Write, change or delete an article, or email the one that leads the newsletter. Publishing is in newsletter-page/route.ts. */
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
  const wrote = async (id: string, by: string | null) => {
    await markEdit(id, by)
    return NextResponse.json({ id })
  }
  try {
    switch (body.action) {
      case 'write':
        return wrote(await writeArticle(body.id, { topic: body.topic, chosen: body.articles, series: body.series }, origin), null)
      case 'trends':
        return wrote(await writeTrendsArticle(body.id, body.quarter, origin), null)
      case 'load':
        return wrote(await loadArticle(body.id, body.issue, access.userId, origin), access.userId)
      case 'blank':
        return wrote(await startBlank(), access.userId)
      case 'another-topic':
        return NextResponse.json(await anotherTopic(body.series))
      case 'topics':
        await findTopics()
        break
      case 'words':
        await saveWords(body.id, body.words, body.was, origin)
        return wrote(body.id, access.userId)
      case 'series':
        await changeSeries(body.id, body.series, body.was, origin)
        return wrote(body.id, access.userId)
      case 'topic-picture':
        await changeArticlePicture(body.id, body.change, body.was, origin)
        return wrote(body.id, access.userId)
      case 'take':
        await saveArticleTake(body.id, body.take, origin, body.by, body.heading)
        return wrote(body.id, access.userId)
      case 'delete':
        await deleteArticle(body.id)
        break
      case 'lead':
        await chooseLead(body.id, origin)
        break
      case 'survey':
        await chooseSurvey(origin)
        break
      case 'label':
        await nameEmail(body.id, body.label, origin)
        break
      case 'draft':
        await draftArticle(body.id, origin)
        break
      case 'test':
        return NextResponse.json({ sent: await testArticle(body.id, body.to, origin) })
      case 'send':
        await approveArticle(body.id, body.version, body.at)
        console.log(`[article] email approved by user ${access.userId}`)
    }
    return NextResponse.json({ ok: true })
  } catch (error) {
    if (error instanceof NewsletterError) return NextResponse.json({ error: error.message }, { status: 409 })
    console.error('[article]', error)
    return NextResponse.json({ error: 'Something went wrong. Try again.' }, { status: 500 })
  }
}
