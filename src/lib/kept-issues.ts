import { appUrl } from './app-url'
import { contentAdmins } from './admins'
import { pointsPerIssue } from './email-design'
import { sendNotice } from './email'
import { addKept, allKept, beingWritten, dropKept, getKept, holdTopic, type Kept } from './kept-store'
import { copyEdit, dropEdit, markEdit } from './last-edit'
import { getLLMProviderAsync } from './llm/provider-factory'
import { NewsletterError, REPLACED_ISSUE, findTopics, followWeek, getWeek, hasList, lastSignoff, openRun, roundStart, saveWeek, seriesById, voice, writeTopic, type Week } from './newsletter'
import { NEXT_ID } from './next-id'
import { viewIssue, type NextView } from './next-issue'
import { addNext, changeNext, readNext, type Next } from './next-store'
import { getSavedIssue, saveIssue } from './page-store'
import type { Synthesis } from './schema'
import { isIssueWeek } from './send-time'
import { inTurn, type Series } from './series'
import { pastSeries } from './series-store'
import { pointsOf, type TopicIdea, type TopicIssue } from './topic-issue'
import { TopicError, suggestTopics, writeTopicIssue } from './topic-writer'
import { getEmailDesign } from './weekly-email'

/** Two or three whole issues to choose from. One is in the draft, and the others wait here. Nothing here can send. */

const KEPT_MAX = 10
const GONE = "That issue isn't here any more. Someone may have used or deleted it. Reload the page."

export interface KeptRow {
  id: string
  headline: string
  topic: string
  /** The id of its series */
  series?: string
  points: number
  writtenAt: string
  /** Left over from an earlier round */
  earlier: boolean
}

/** Every round brings its own, so what is left from earlier ones never counts */
const isNew = ({ writtenAt }: TopicIssue, since: string) => writtenAt >= since

async function newlyKept(): Promise<Kept[]> {
  const [kept, since] = await Promise.all([allKept(), roundStart()])
  return kept.filter(({ issue }) => isNew(issue, since))
}

export async function listKept(): Promise<KeptRow[]> {
  const [kept, since] = await Promise.all([allKept(), roundStart()])
  return kept.map(({ id, issue }) => ({ id, headline: issue.headline, topic: issue.topic, series: issue.series, points: pointsOf(issue).length, writtenAt: issue.writtenAt, earlier: !isNew(issue, since) }))
}

export async function viewKept(id: string, origin: string): Promise<NextView | null> {
  const kept = await getKept(id)
  return kept && viewIssue(kept, origin)
}

export async function deleteKept(id: string): Promise<void> {
  await dropKept(id)
  await dropEdit(id)
}

const contentOf = ({ issue, take, takeHeading, by }: Next): Next => ({ issue, ...(take ? { take, takeHeading, by } : {}) })

/** Puts another issue in place of the one that was picked, which is kept in turn. Each has its own words, pictures and take. Sends nothing. */
export async function swapIn(id: string, origin: string): Promise<void> {
  const kept = await getKept(id)
  if (!kept) throw new NewsletterError(GONE)
  if (await getWeek()) await intoWeek(await openRun(), kept, origin)
  else await intoNext(kept)
}

/** Keeps the old one first and lets go of the new one last, so a failure half way loses neither. there: the issue in that place now. */
async function swap(kept: Kept, old: (Next & Pick<Kept, 'web'>) | null, place: string, there: () => Promise<TopicIssue | undefined>, putIn: () => Promise<void>): Promise<void> {
  const oldId = old && (await addKept({ ...contentOf(old), ...(old.web ? { web: old.web } : {}) }))
  try {
    await putIn()
  } catch (error) {
    // Unless the new one did get in, when this is the only copy of the old one
    if (oldId && (await there().then((now) => now?.savedAt !== kept.issue.savedAt, () => false))) await dropKept(oldId)
    throw error
  }
  if (oldId) await copyEdit(place, oldId)
  await dropEdit(place)
  await copyEdit(kept.id, place)
  await deleteKept(kept.id)
}

async function intoWeek(run: Synthesis, kept: Kept, origin: string): Promise<void> {
  const { format, issue } = run.overview!.newsletter!
  if (format !== 'topic') throw new NewsletterError('This issue is a survey of the news. Choose Single topic first.')
  const { take, takeHeading, by, page, edited, off, deleted, slug } = await getSavedIssue(run.id)
  // Its readers would keep the old one, and its corrections would sit under the new one
  if (page) throw new NewsletterError('This issue is already on your web page. Take it off there first, then swap it.')
  // One without an issue belongs to the survey
  if (!issue && take && kept.take) throw new NewsletterError('Your take on the survey is still in this draft, and this issue has a take of its own. Choose Survey, copy or delete your take there, then try again.')
  await swap(kept, issue ? { issue, take, takeHeading, by, ...(edited || off || deleted || slug ? { web: { edited, off, deleted, slug } } : {}) } : null, run.id, async () => (await openRun()).overview!.newsletter!.issue, async () => {
    await saveWeek(run, { format: 'topic', issue: kept.issue }, issue?.savedAt ?? null)
    if (!issue && !kept.take) return
    try {
      await saveIssue(run.id, { ...kept.web, take: kept.take, takeHeading: kept.takeHeading, by: kept.by })
    } catch (error) {
      // Never someone's take under another issue
      if (issue) await saveWeek(run, { issue }, kept.issue.savedAt)
      throw error
    }
  })
  await followWeek(origin)
}

async function intoNext(kept: Kept): Promise<void> {
  const old = await readNext()
  await swap(kept, old, NEXT_ID, async () => (await readNext())?.issue, async () => {
    if (!old) {
      if (!(await addNext(contentOf(kept)))) throw new NewsletterError(REPLACED_ISSUE)
      return
    }
    // Its take can change without the issue changing
    const was = JSON.stringify(old)
    if (!(await changeNext((now) => (JSON.stringify(now) === was ? contentOf(kept) : null)))) throw new NewsletterError(REPLACED_ISSUE)
  })
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** What the issues there are already about, and the one that is being written */
async function taken(week: Week | null): Promise<string[]> {
  const [kept, next, writing] = await Promise.all([allKept(), readNext(), beingWritten()])
  return [writing, week?.issue?.topic, next?.issue.topic, ...kept.map(({ issue }) => issue.topic)].flatMap((t) => t ?? [])
}

const unused = (ideas: TopicIdea[], topics: string[]) => ideas.find(({ topic }) => !topics.some((t) => same(t, topic)))

/** Which series one more issue could be in: first any that none of this round's issues is in, then the one that waited longest. The issue in the draft is about the one that is due, whatever else is there. */
export async function seriesToWrite(drafted: boolean): Promise<Series[]> {
  const { newsletter: { series } } = await getEmailDesign()
  if (series.length === 0) return []
  const [kept, next, past] = await Promise.all([newlyKept(), readNext(), pastSeries()])
  // This week's own issue is the newest of the past ones
  const there = drafted ? [next?.issue.series, ...kept.map(({ issue }) => issue.series)].flatMap((id) => id ?? []) : []
  return inTurn(series, [...there, ...past])
}

/** A theme that none of the issues has yet, for this series if one is named. Thinking of one takes time, so it is asked for apart from the writing. */
export async function anotherTopic(seriesId?: string | null): Promise<TopicIdea> {
  const week = await getWeek()
  const topics = await taken(week)
  const series = await seriesById(seriesId)
  const ready = unused((week?.topics ?? []).filter((t) => !series || t.series === series.id), topics)
  if (ready) return ready
  const [known, provider, { newsletter: set }] = await Promise.all([voice(), getLLMProviderAsync(), getEmailDesign()])
  const turnedDown = [...new Set([...topics, ...(week?.topics ?? []).map(({ topic }) => topic)])]
  const idea = unused(await suggestTopics(known, provider, { turnedDown, weeks: set.every, points: pointsPerIssue(set), ...(series ? { series: [series] } : {}) }), topics)
  if (!idea) throw new NewsletterError(`Distill couldn't find another story strong enough to carry an issue${series ? ` in ${series.name}` : ''}. Type a topic of your own.`)
  return idea
}

/** Writes one more issue to choose from. chosen: the articles behind a suggestion. */
export async function writeChoice(topic: string, chosen: string[], series?: string | null): Promise<void> {
  const full = async () => (await newlyKept()).length >= KEPT_MAX
  const FULL = `There are ${KEPT_MAX} issues waiting already. Use or delete one first.`
  if (await full()) throw new NewsletterError(FULL)
  const letGo = await holdTopic(topic)
  const [known, provider, signoff, { newsletter: set }] = await Promise.all([voice(), getLLMProviderAsync(), lastSignoff(), getEmailDesign()])
  try {
    const issue = await writeTopicIssue(topic, known, provider, chosen, pointsPerIssue(set), set.series.find((s) => s.id === series))
    // Kept even when others arrived meanwhile, rather than lost
    await markEdit(await addKept({ issue: { ...issue, signoff } }), null)
  } catch (error) {
    if (error instanceof TopicError) throw new NewsletterError(error.message)
    throw error
  } finally {
    await letGo?.()
  }
}

const DAY = 24 * 60 * 60 * 1000

/** ready: how many this round has brought so far */
export type Filled = { status: 'off' | 'busy' | 'enough' | 'wrote' | 'failed'; ready: number; error?: string }

/**
 * After the weekly run, in a week with an issue: writes one more issue each
 * time it is called, until there are as many new ones as the email settings
 * ask for, whatever is left from before or was prepared for the draft.
 * The first goes in the draft when that has none. Then it tells the people who
 * choose. last: writes nothing, and only tells them how far it got when there
 * are too few.
 */
export async function fillChoices(origin: string, now: Date, last: boolean): Promise<Filled> {
  const { newsletter: set } = await getEmailDesign()
  const off: Filled = { status: 'off', ready: 0 }
  if (set.choices < 2 || set.format !== 'topic' || !isIssueWeek(now, set) || !(await hasList())) return off
  const week = await getWeek()
  // Without one from today the synthesis didn't run, or it has gone out already
  if (!week || week.format !== 'topic' || now.getTime() - (await openRun()).periodEnd.getTime() > DAY) return off
  const since = await roundStart()
  const ready = (week.issue && isNew(week.issue, since) ? 1 : 0) + (await newlyKept()).length
  if (week.issue && ready >= set.choices) return { status: 'enough', ready }
  if (last) {
    const error = await tell(ready, set.choices, origin)
    return { status: 'failed', ready, error: [week.issue ? `Only ${ready} of ${set.choices} issues could be written.` : 'No issue could be written for the draft.', error].filter(Boolean).join(' ') }
  }
  if (await beingWritten()) return { status: 'busy', ready }
  try {
    // Thinking of topics and writing an issue don't fit in one run
    const topics = await taken(week)
    const order = await seriesToWrite(week.issue !== null)
    // One from each series, unless nothing strong was found for the one whose turn it is
    const idea = order.flatMap((s) => unused(week.topics.filter((t) => t.series === s.id), topics) ?? [])[0] ?? unused(week.topics, topics)
    if (!idea) {
      await findTopics()
      return { status: 'wrote', ready }
    }
    const { topic, market, series } = idea
    const letGo = await holdTopic(topic)
    if (!letGo) return { status: 'busy', ready }
    try {
      if (week.issue) await writeChoice(topic, market, series)
      else {
        await writeTopic(topic, market, origin, series)
        await markEdit(week.id, null)
      }
    } finally {
      await letGo()
    }
    const error = ready + 1 < set.choices ? undefined : await tell(ready + 1, set.choices, origin)
    return { status: 'wrote', ready: ready + 1, ...(error ? { error } : {}) }
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Unknown error'
    console.error('[newsletter] an issue to choose from was not written:', reason)
    return { status: 'failed', ready, error: reason }
  }
}

async function tell(ready: number, wanted: number, origin: string): Promise<string | undefined> {
  const link = `${appUrl() ?? origin}/dashboard/publish`
  const [week, kept, all, to] = await Promise.all([getWeek(), newlyKept(), allKept(), contentAdmins()])
  const left = all.length - kept.length
  const headlines = [week?.issue?.headline, ...kept.map(({ issue }) => issue.headline)].flatMap((h) => h ?? [])
  const drafted = Boolean(week?.issue)
  const count = headlines.length
  const short = [...(ready < wanted ? [`Distill couldn't write all ${wanted} this time.`] : []), ...(count > 0 && !drafted ? ['It wrote none for the draft, which is still empty. Put one of these in it, or write one about a topic of your own.'] : [])]
  const earlier = left > 0 ? [`${left === 1 ? 'One from an earlier round is' : `${left} from earlier rounds are`} still there too.`] : []
  const notice = await sendNotice(to, count > 0
    ? {
        subject: count === 1 ? 'The next newsletter is ready to review' : `${count} newsletters to choose from`,
        lines: [
          ...short,
          ...(count > 1 ? [`Each is a whole issue on its own theme. ${drafted ? 'The first is in the draft. Swap it for another whenever you like, and the rest' : 'Those you don\'t use'} stay for later.`] : []),
          ...headlines.map((h, i) => `${i + 1}. ${h}`),
          ...earlier,
          'Nobody gets anything until you or another admin sends it.',
        ],
        link,
        label: count === 1 ? 'Review the newsletter' : 'Choose one',
      }
    : { subject: 'The newsletter needs your help', lines: [...short, 'Choose a topic yourself, or send a survey of the news instead.', ...earlier], link, label: 'Open the newsletter page' })
  return notice.error && `The email about it wasn't fully sent: ${notice.error}`
}
