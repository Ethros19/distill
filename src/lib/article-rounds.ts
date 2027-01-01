import { appUrl } from './app-url'
import { contentAdmins } from './admins'
import { allArticles, leadArticle, type Article } from './article-store'
import { chooseLead, unsentLead, waitingLead, writeArticle } from './articles'
import { pointsPerIssue } from './email-design'
import { sendNotice } from './email'
import { markEdit } from './last-edit'
import { getLLMProviderAsync } from './llm/provider-factory'
import { NewsletterError, beginWeek, findTopics, hasList, newestRun, seriesById, voice } from './newsletter'
import type { Synthesis } from './schema'
import { isIssueWeek } from './send-time'
import { inTurn, type Series } from './series'
import { pastSeries } from './series-store'
import type { TopicIdea } from './topic-issue'
import { suggestTopics } from './topic-writer'
import { getEmailDesign } from './weekly-email'
import { beingWritten, holdTopic } from './writing-lock'

/** The articles that Distill writes by itself, on the Monday of a newsletter, for people to choose from. Nothing here can send. */

/** Enough to keep Distill from telling the same again */
const REMEMBERED = 30

/** The day the newest round began. Empty before the first synthesis. */
export const roundStart = (): Promise<string> => newestRun().then((run) => run.periodEnd.toISOString().slice(0, 10), () => '')

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** What the last articles are about, and the one that is being written */
async function taken(): Promise<string[]> {
  const [articles, writing] = await Promise.all([allArticles(), beingWritten()])
  return [writing, ...articles.slice(0, REMEMBERED).map(({ issue }) => issue?.topic)].flatMap((t) => t || [])
}

const unused = (ideas: TopicIdea[], topics: string[]) => ideas.find(({ topic }) => !topics.some((t) => same(t, topic)))

/** Which series one more article could be in: first any that none of this round's is in, then the one that waited longest */
export async function seriesToWrite(): Promise<Series[]> {
  const { newsletter: { series } } = await getEmailDesign()
  if (series.length === 0) return []
  const [articles, since, past] = await Promise.all([allArticles(), roundStart(), pastSeries()])
  return inTurn(series, [...articles.filter((a) => a.createdAt >= since).flatMap(({ issue }) => issue?.series ?? []), ...past])
}

const ideasNow = async (): Promise<TopicIdea[]> => (await newestRun().catch(() => null))?.overview?.newsletter?.topics ?? []

/** A theme that none of the articles has yet, for this series if one is named. Thinking of one takes time, so it is asked for apart from the writing. */
export async function anotherTopic(seriesId?: string | null): Promise<TopicIdea> {
  const [ideas, topics, series] = await Promise.all([ideasNow(), taken(), seriesById(seriesId)])
  const ready = unused(ideas.filter((t) => !series || t.series === series.id), topics)
  if (ready) return ready
  const [known, provider, { newsletter: set }] = await Promise.all([voice(), getLLMProviderAsync(), getEmailDesign()])
  const turnedDown = [...new Set([...topics, ...ideas.map(({ topic }) => topic)])]
  const idea = unused(await suggestTopics(known, provider, { turnedDown, weeks: set.every, points: pointsPerIssue(set), ...(series ? { series: [series] } : {}) }), topics)
  if (!idea) throw new NewsletterError(`Distill couldn't find another story strong enough to carry an article${series ? ` in ${series.name}` : ''}. Type a topic of your own.`)
  return idea
}

const DAY = 24 * 60 * 60 * 1000

/** ready: how many this round has brought so far */
export type Filled = { status: 'off' | 'busy' | 'enough' | 'wrote' | 'failed'; ready: number; error?: string }

/** The first of a round leads the next newsletter, unless another is waiting to, someone chose a survey, or this round's has gone out or is scheduled already. Fails when Resend can't say, so whoever leads stays. */
async function leadWith(id: string, round: string, origin: string): Promise<void> {
  const [lead, waiting, articles, run] = await Promise.all([leadArticle(), unsentLead(), allArticles(), newestRun()])
  if (run.overview?.newsletter?.format === 'survey') return
  if (waiting && waiting.id !== id) return
  const settled = [...articles, ...(lead ? [lead] : [])].some((a) => a.approvedAt && (a.goesAt ?? a.sentAt ?? a.approvedAt) >= round)
  if (!settled) await chooseLead(id, origin, false)
}

/**
 * After the weekly run, in a week with a newsletter: writes one more article
 * each time it is called, until there are as many new ones as the email
 * settings ask for, whatever is left from before. Then it tells the people who
 * choose. last: writes nothing, and only tells them how far it got when there
 * are too few.
 */
export async function fillChoices(origin: string, now: Date, last: boolean): Promise<Filled> {
  const { newsletter: set } = await getEmailDesign()
  const off: Filled = { status: 'off', ready: 0 }
  if (set.choices < 2 || set.format !== 'topic' || !isIssueWeek(now, set) || !(await hasList())) return off
  const run = await newestRun().catch(() => null)
  // Without one from today the synthesis didn't run
  if (!run || now.getTime() - run.periodEnd.getTime() > DAY) return off
  const round = await roundStart()
  const articles = (await allArticles()).filter((a) => a.round === round)
  const ready = articles.length
  if (ready >= set.choices) return { status: 'enough', ready }
  if (last) {
    const error = await tell(articles, set.choices, origin)
    return { status: 'failed', ready, error: [`Only ${ready} of ${set.choices} articles could be written.`, error].filter(Boolean).join(' ') }
  }
  if (await beingWritten()) return { status: 'busy', ready }
  try {
    // Thinking of topics and writing an article don't fit in one run
    const [ideas, topics, order] = await Promise.all([ideasNow(), taken(), seriesToWrite()])
    // One from each series, unless nothing strong was found for the one whose turn it is
    const idea = order.flatMap((s) => unused(ideas.filter((t) => t.series === s.id), topics) ?? [])[0] ?? unused(ideas, topics)
    if (!idea) {
      await findTopics()
      return { status: 'wrote', ready }
    }
    const letGo = await holdTopic(idea.topic)
    if (!letGo) return { status: 'busy', ready }
    try {
      const id = await writeArticle(null, { topic: idea.topic, chosen: idea.market, series: idea.series }, origin, round)
      await markEdit(id, null)
      // The article is there either way, and someone can still choose it
      await leadWith(id, round, origin).catch((error) => console.error('[article] not put in the newsletter:', error))
    } finally {
      await letGo()
    }
    const error = ready + 1 < set.choices ? undefined : await tell((await allArticles()).filter((a) => a.round === round), set.choices, origin)
    return { status: 'wrote', ready: ready + 1, ...(error ? { error } : {}) }
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Unknown error'
    console.error('[article] one to choose from was not written:', reason)
    return { status: 'failed', ready, error: reason }
  }
}

const link = (origin: string, path: string) => `${appUrl() ?? origin}/dashboard/publish/${path}`

/** What the next newsletter starts with, as things stand */
async function leading(): Promise<string> {
  const lead = await waitingLead()
  return lead ? `\u201c${lead.issue!.headline}\u201d leads the next newsletter, until you choose another one there.` : 'None leads the next newsletter yet. Choose one under Newsletter.'
}

async function tell(articles: Article[], wanted: number, origin: string): Promise<string | undefined> {
  const count = articles.length
  const short = count < wanted ? [`Distill couldn't write all ${wanted} this time.`] : []
  const notice = await sendNotice(await contentAdmins(), count > 0
    ? {
        subject: count === 1 ? 'A new article is ready to read' : `${count} new articles to choose from`,
        lines: [
          ...short,
          ...(count > 1 ? ['Each is a whole article on its own theme. Publish any of them on your web page whenever you like, and the rest stay for later.'] : []),
          ...articles.map(({ issue }, i) => `${i + 1}. ${issue?.headline}`),
          await leading(),
          'Nothing is published or sent until you or another admin does it.',
        ],
        link: link(origin, 'web-page'),
        label: count === 1 ? 'Read it' : 'Read them',
      }
    : { subject: 'The newsletter needs your help', lines: [...short, 'Write an article yourself, or send a survey of the news instead.', await leading()], link: link(origin, 'web-page/new'), label: 'Write an article' })
  return notice.error && `The email about it wasn't fully sent: ${notice.error}`
}

/** After the weekly run, when an article leads the newsletter: tell the people who can write, choose and send it. Never throws. */
export async function askForArticle(run: Synthesis, origin: string): Promise<{ status: 'off' | 'waiting' | 'failed'; error?: string }> {
  try {
    if (!(await hasList())) return { status: 'off' }
    await beginWeek(run)
    const [{ newsletter: { choices, format } }, lead, to] = await Promise.all([getEmailDesign(), waitingLead(), contentAdmins()])
    const more = format === 'topic' && choices > 1
    const coming = `Distill is ${lead ? 'also ' : ''}writing ${choices} new articles, each on its own theme. You get another email when they are ready, within the hour.`
    const nobody = 'Nobody gets anything until you or another admin sends it.'
    const topics = run.overview?.newsletter?.topics ?? []
    const notice = await sendNotice(to, lead ? {
      subject: `Ready to review: ${lead.issue!.headline}`,
      lines: ['This article leads the next newsletter. Read it once more, then approve the email.', ...(more ? [coming] : []), nobody],
      link: link(origin, 'newsletter'),
      label: 'Review the newsletter',
    } : more ? {
      subject: `Distill is writing ${choices} articles to choose from`,
      lines: [coming, nobody],
      link: link(origin, 'web-page'),
      label: 'Open the web page tab',
    } : {
      subject: 'Choose the next article',
      lines: [
        topics.length > 0 ? 'Distill read the latest news and has some ideas. Pick one, or type your own, and Distill writes the article for you to review.' : 'Pick what the next article is about, and Distill writes it for you to review.',
        ...topics.map((t, i) => `${i + 1}. ${t.topic}`),
        `You can also send a survey of the news instead. ${nobody}`,
      ],
      link: link(origin, 'web-page/new'),
      label: 'Choose a topic',
    })
    return { status: 'waiting', ...(notice.error ? { error: `The email about the newsletter wasn't fully sent: ${notice.error}` } : {}) }
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Unknown error'
    console.error('[article] nobody was asked for one:', reason)
    return { status: 'failed', error: `Nobody was asked for an article: ${reason}` }
  }
}
