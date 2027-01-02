import { createHash } from 'node:crypto'
import { addArticle, allArticles, asNewsletter, changeArticle, dropArticle, dropLead, getArticle, isWritten, leadArticle, mayBeSent, saveLead, type Article } from './article-store'
import { pointsPerIssue } from './email-design'
import type { LoadedIssue } from './issue-file'
import { isMisnumbered, nextNumber, saveNumber } from './issue-numbers'
import { dropEdit } from './last-edit'
import { followBroadcast, matchSent } from './issues'
import type { LLMProvider } from './llm/provider'
import { getLLMProviderAsync } from './llm/provider-factory'
import {
  NewsletterError, REPLACED_ISSUE, broadcastName, broadcastOf, call, canRewriteLatest, chooseFormat, connect, draftView, dropSurvey, ensureSegment, find, fromFile, isSettled, lastSignoff, rewriteLatest, sendApproved, sendTest, seriesById, signer, updatePage, voice, withPicture, withSeries, withWords,
  type Broadcast, type PictureChange, type Review,
} from './newsletter'
import { dropIssue, forgetPage, getSavedIssue, saveIssue, type SavedIssue } from './page-store'
import { quarterLabel, type Quarter } from './quarter'
import { topicPicture, type StoryPicture } from './story-pictures'
import type { TopicIssue, TopicWords } from './topic-issue'
import { TopicError, writeTopicIssue, type Voice } from './topic-writer'
import { writeTrendsIssue } from './trend-issue'
import { getReport } from './trends'
import { buildArticleLetter, getEmailDesign, pageOf } from './weekly-email'
import { holdTopic } from './writing-lock'

/**
 * Writing articles for the web page, and emailing them. An article never needs
 * an email: that is made when someone has it lead a newsletter. Distill only
 * ever makes a draft in Resend, and a person sends it.
 */

const MISSING = 'This article has been deleted.'
const SETTLED = "This article's email has already been sent or scheduled, so it can't be changed here."
const UNWRITTEN = 'Write a headline and a story first.'

/** Goes up when every email is built differently, so that drafts from before are made again */
const BUILD = 2

/** Everything readers would notice, so a draft from before a change can be told apart */
async function versionFor({ id, label, issue }: Article, { take, takeHeading, by }: SavedIssue): Promise<string> {
  const address = isWritten(issue) ? await pageOf(id, asNewsletter(issue)) : null
  return createHash('sha256').update(JSON.stringify([BUILD, label, issue?.savedAt, take, takeHeading, by?.id, ...(address ? [address] : [])])).digest('hex')
}

const isOut = (article: Article, broadcast: Broadcast | null) => Boolean(article.sentAt) || (broadcast ? isSettled(broadcast.status) : mayBeSent(article))

const NOT_APPROVED = { approvedAt: undefined, goesAt: undefined }

/** Keeps its web page in step with the email, also when that was deleted in Resend before its time */
async function followEmail(article: Article, broadcast: Broadcast | null): Promise<void> {
  if (broadcast) {
    await updatePage(() => followBroadcast(article.id, broadcast))
    const out = isSettled(broadcast.status)
    if (out === Boolean(article.approvedAt) || article.sentAt) return
    // Someone scheduled it in Resend, or cancelled it there
    const approval = out ? { approvedAt: new Date().toISOString(), goesAt: broadcast.scheduled_at ?? undefined } : NOT_APPROVED
    await updatePage(() => changeArticle(article.id, (now) => (now.broadcastId === article.broadcastId && now.approvedAt === article.approvedAt ? { ...now, ...approval } : null)))
  } else if (article.approvedAt && !isOut(article, null)) {
    await updatePage(async () => {
      await followBroadcast(article.id, { status: 'canceled', scheduled_at: null, sent_at: null })
      // Remembered, so it isn't taken for sent once the time has passed
      await changeArticle(article.id, (now) => (now.broadcastId === article.broadcastId ? { ...now, ...NOT_APPROVED } : null))
    })
  }
}

async function broadcastFor({ broadcastId }: Article): Promise<Broadcast | null> {
  if (!broadcastId) return null
  const { resend } = await connect()
  return find(() => resend.broadcasts.get(broadcastId))
}

/** The article, as long as it can still change */
async function open(id: string): Promise<Article> {
  const article = await getArticle(id)
  if (!article) throw new NewsletterError(MISSING)
  if (isOut(article, await broadcastFor(article))) throw new NewsletterError(SETTLED)
  return article
}

/** The same, when it is still the version that was read */
async function openIssue(id: string, was: string): Promise<TopicIssue> {
  const { issue } = await open(id)
  if (!issue || issue.savedAt !== was) throw new NewsletterError(REPLACED_ISSUE)
  return issue
}

/** was: the version of the article that was read, or null when there was none */
async function saveContent(id: string, was: string | null, issue: TopicIssue): Promise<void> {
  if (!(await changeArticle(id, (now) => ((now.issue?.savedAt ?? null) === was ? { ...now, issue } : null)))) throw new NewsletterError(REPLACED_ISSUE)
}

// ---------------------------------------------------------------------------
// Writing and changing one
// ---------------------------------------------------------------------------

/** As in the newest article that has one, since most people sign off the same way each time */
const usualSignoff = async (): Promise<string> => (await allArticles()).find((a) => a.issue?.signoff)?.issue?.signoff || lastSignoff()

/** An empty page, for a person to write. Answers with its id. */
export async function startBlank(): Promise<string> {
  const now = new Date().toISOString()
  return addArticle({
    issue: {
      topic: '', headline: '', preview: '', intro: '', story: '', nearby: '', moment: '', links: '', signoff: await usualSignoff(),
      questions: [], market: [], sources: [], check: [], by: 'person', writtenAt: now, savedAt: now,
    },
  })
}

export interface Wanted {
  topic: string
  /** The articles behind a suggestion */
  chosen?: string[]
  /** The id of its series */
  series?: string | null
}

/** Distill writes about a topic, from published articles. id: the article it replaces, or null for a new one. Answers with its id. */
export async function writeArticle(id: string | null, { topic, chosen = [], series }: Wanted, origin: string, round?: string): Promise<string> {
  const [{ newsletter: set }, kind] = await Promise.all([getEmailDesign(), seriesById(series)])
  // So nobody is given the same theme meanwhile. One of a round is held already.
  const letGo = id || round ? null : await holdTopic(topic)
  try {
    return await writeInto(id, origin, (known, provider) => writeTopicIssue(topic, known, provider, chosen, pointsPerIssue(set), kind), round)
  } finally {
    await letGo?.()
  }
}

/** The same, about what the quarter's report on the Trends page found */
export async function writeTrendsArticle(id: string | null, quarter: Quarter, origin: string): Promise<string> {
  const report = await getReport(quarter)
  if (!report) throw new NewsletterError(`The Macro Trend Report for ${quarterLabel(quarter)} hasn't been written yet.`)
  const series = id ? (await getArticle(id))?.issue?.series : undefined
  return writeInto(id, origin, async (known, provider) => ({ ...(await writeTrendsIssue(report, known, provider)), ...(series ? { series } : {}) }))
}

/** What a person wrote about something else still stands */
async function writeInto(id: string | null, origin: string, write: (known: Voice, provider: LLMProvider) => Promise<Omit<TopicIssue, 'signoff'>>, round?: string): Promise<string> {
  const before = id ? (await open(id)).issue : null
  const [known, provider, signoff] = await Promise.all([voice(), getLLMProviderAsync(), before?.signoff || usualSignoff()])
  try {
    const issue: TopicIssue = { ...(await write(known, provider)), moment: before?.moment ?? '', signoff }
    if (!id) return await addArticle({ issue, ...(round ? { round } : {}) })
    // Writing takes a few minutes, and its email may have gone out meanwhile
    await open(id)
    await saveContent(id, before?.savedAt ?? null, issue)
    await forgetPage(id)
  } catch (error) {
    if (error instanceof TopicError) throw new NewsletterError(error.message)
    throw error
  }
  await follow(id, origin)
  return id
}

/** One that was written outside Distill, as a new article or in place of another. Answers with its id. */
export async function loadArticle(id: string | null, loaded: LoadedIssue, userId: string, origin: string): Promise<string> {
  const before = id ? (await open(id)).issue : null
  const { issue, ...author } = await fromFile(loaded, userId)
  const at = id ?? (await addArticle({ issue }))
  if (id) {
    await saveContent(id, before?.savedAt ?? null, issue)
    await forgetPage(id)
  }
  if (author.take) await saveIssue(at, { ...(await getSavedIssue(at)), ...author })
  await follow(at, origin)
  return at
}

/** was: the version that the person changed */
export async function saveWords(id: string, words: TopicWords, was: string, origin: string): Promise<void> {
  await saveContent(id, was, withWords(await openIssue(id, was), words))
  await follow(id, origin)
}

export async function changeArticlePicture(id: string, change: PictureChange, was: string, origin: string): Promise<void> {
  const issue = await openIssue(id, was)
  if (change === 'draw' && !isWritten(issue)) throw new NewsletterError(UNWRITTEN)
  await saveContent(id, was, await withPicture(issue, change))
  await follow(id, origin)
}

export async function changeSeries(id: string, series: string | null, was: string, origin: string): Promise<void> {
  await saveContent(id, was, await withSeries(await openIssue(id, was), series))
  await follow(id, origin)
}

/** The author's own words. Empty takes them out. */
export async function saveArticleTake(id: string, take: string, origin: string, by: { id: string; name: string } | null, heading: string): Promise<void> {
  await open(id)
  const saved = await getSavedIssue(id)
  await saveIssue(id, { ...saved, take: take || undefined, takeHeading: (take && heading) || undefined, by: take && by ? await signer(by, saved.by) : undefined })
  await follow(id, origin)
}

async function removeDraft(broadcast: Broadcast | null): Promise<void> {
  if (broadcast?.status !== 'draft') return
  const { resend } = await connect()
  await find(() => resend.broadcasts.remove(broadcast.id))
}

/** Deletes one that was never emailed, with its take and any draft in Resend */
export async function deleteArticle(id: string): Promise<void> {
  const article = await getArticle(id)
  if (!article) return
  const [broadcast, saved, lead] = await Promise.all([broadcastFor(article), getSavedIssue(id), leadArticle()])
  if (isOut(article, broadcast)) throw new NewsletterError("This article's email has already been sent or scheduled, so it can't be deleted.")
  if (saved.page) throw new NewsletterError('This article is on your web page. Unpublish it first.')
  await removeDraft(broadcast)
  if (lead?.id === id) await dropLead()
  await dropArticle(id)
  await dropIssue(id)
  await dropEdit(id)
}

export interface ArticleView {
  id: string
  issue: (TopicIssue & { picture?: StoryPicture }) | null
  /** It has a headline and a story, so it can be published */
  written: boolean
  /** Its email went out or is scheduled, or may have. Only its copy on the web page can change then. */
  out: boolean
  take: Pick<NonNullable<Review['draft']>, 'take' | 'takeHeading' | 'takeBy'>
}

export async function viewArticle(id: string): Promise<ArticleView | null> {
  const article = await getArticle(id)
  if (!article) return null
  // Its page is there to read when Resend can't be reached. A change is refused until it can.
  const [broadcast, saved, design] = await Promise.all([broadcastFor(article).catch(() => undefined), getSavedIssue(id), getEmailDesign()])
  const { issue } = article
  const picture = issue && topicPicture(issue, design, '')
  return {
    id,
    issue: issue && { ...issue, ...(picture ? { picture } : {}) },
    written: isWritten(issue),
    out: broadcast === undefined ? Boolean(article.sentAt ?? article.approvedAt) : isOut(article, broadcast),
    take: { take: saved.take ?? '', takeHeading: saved.takeHeading ?? '', takeBy: saved.by ? { id: saved.by.id, name: saved.by.name } : null },
  }
}

// ---------------------------------------------------------------------------
// The email it leads
// ---------------------------------------------------------------------------

/** Makes its draft in Resend, or brings that up to date. Sends nothing. */
export async function draftArticle(id: string, origin: string): Promise<void> {
  const article = await getArticle(id)
  if (!article) throw new NewsletterError(MISSING)
  if (!isWritten(article.issue)) throw new NewsletterError(UNWRITTEN)
  const connection = await connect()
  const { resend } = connection
  const [saved, existing] = await Promise.all([getSavedIssue(id), broadcastFor(article)])
  if (isOut(article, existing)) throw new NewsletterError(SETTLED)
  const letter = await buildArticleLetter(article, article.issue, origin)
  const number = await nextNumber(resend)
  const content = await broadcastOf(letter, connection, await ensureSegment(resend), number)
  const version = await versionFor(article, saved)
  const { address } = letter
  // Resend doesn't change one that was cancelled
  if (existing?.status === 'draft') {
    await call(() => resend.broadcasts.update(existing.id, content))
    await saveNumber(existing.id, number)
    await changeArticle(id, (now) => ({ ...now, version, address, ...NOT_APPROVED }))
  } else {
    const made = await call(() => resend.broadcasts.create({ ...content, name: broadcastName(letter) }))
    await saveNumber(made.id, number)
    await changeArticle(id, (now) => ({ ...now, broadcastId: made.id, version, address, ...NOT_APPROVED }))
  }
}

/** After a change: brings the email it leads up to date. The change itself is saved, so a problem in Resend mustn't look as if it is lost. Newsletter then says that the email is behind. */
export async function follow(id: string, origin: string): Promise<void> {
  const lead = await leadArticle()
  if (lead?.id !== id || !isWritten(lead.issue)) return
  try {
    await draftArticle(id, origin)
  } catch (error) {
    console.error('[article] its email was not updated:', error instanceof Error ? error.message : error)
  }
}

/** One that no longer leads has no draft that someone could send by mistake. One that is scheduled still goes. */
async function letGo(id: string): Promise<void> {
  try {
    const article = await getArticle(id)
    const broadcast = article && (await broadcastFor(article))
    if (broadcast?.status !== 'draft') return
    await removeDraft(broadcast)
    await changeArticle(id, (now) => (now.broadcastId === broadcast.id ? { ...now, broadcastId: undefined, version: undefined, address: undefined, ...NOT_APPROVED } : null))
  } catch (error) {
    console.error('[article] its old draft is still in Resend:', error instanceof Error ? error.message : error)
  }
}

/** This article leads the next newsletter, published or not. Makes its draft, and sends nothing. byHand: someone chose it, so a survey that was waiting makes way. */
export async function chooseLead(id: string, origin: string, byHand = true): Promise<void> {
  const article = await getArticle(id)
  if (!article) throw new NewsletterError(MISSING)
  if (!isWritten(article.issue)) throw new NewsletterError(UNWRITTEN)
  if (isOut(article, await broadcastFor(article))) throw new NewsletterError('This article has already been emailed, or is scheduled. Choose another one.')
  const before = await leadArticle()
  await saveLead(id)
  if (before && before.id !== id) await letGo(before.id)
  if (byHand) await dropSurvey().catch((error) => console.error('[article] the survey still has a draft:', error instanceof Error ? error.message : error))
  await follow(id, origin)
}

/** The next newsletter is a survey of the news, without an article */
export async function chooseSurvey(origin: string): Promise<void> {
  // First, because it says no when this week's survey has gone out
  await chooseFormat('survey', origin)
  const before = await leadArticle()
  await dropLead()
  if (before) await letGo(before.id)
}

/** What its email is called, in place of the newsletter's name. Empty for that name. */
export async function nameEmail(id: string, label: string, origin: string): Promise<void> {
  await open(id)
  if (!(await changeArticle(id, (now) => ({ ...now, label: label || undefined })))) throw new NewsletterError(MISSING)
  await follow(id, origin)
}

/** Its draft, to these addresses only */
export async function testArticle(id: string, to: string[], origin: string): Promise<number> {
  const article = await getArticle(id)
  if (!article) throw new NewsletterError(MISSING)
  return sendTest(await broadcastFor(article), to, origin)
}

/** A person has read this version and says to send it, now or at a set time */
export async function approveArticle(id: string, version: string, at?: string): Promise<void> {
  const article = await getArticle(id)
  if (!article) throw new NewsletterError(MISSING)
  const { resend } = await connect()
  const behind = async () => {
    const [now, saved] = await Promise.all([getArticle(id), getSavedIssue(id)])
    return !now || now.version !== (await versionFor(now, saved))
  }
  await sendApproved(resend, await broadcastFor(article), version, behind, { id, leads: Boolean(article.address), at })
  // It is on its way, whatever happens to the record of it
  await updatePage(() => changeArticle(id, (now) => ({ ...now, approvedAt: new Date().toISOString(), goesAt: at })))
}

/** A waiting draft goes to the list that was just chosen */
export async function moveDrafts(): Promise<void> {
  const { resend } = await connect()
  const segmentId = await ensureSegment(resend)
  for (const article of await allArticles()) {
    try {
      const broadcast = article.sentAt ? null : await broadcastFor(article)
      if (broadcast?.status === 'draft' && broadcast.segment_id !== segmentId) await call(() => resend.broadcasts.update(broadcast.id, { segmentId }))
    } catch (error) {
      // The list was chosen all the same. This one can't be sent until it has it, and its page says so.
      console.error('[article] list not changed:', error instanceof Error ? error.message : error)
    }
  }
}

export interface ArticleRow {
  id: string
  /** What its email is called, if not the newsletter */
  label?: string
  headline: string
  /** Of its email. A draft is anything that nobody has sent. */
  state: 'draft' | 'scheduled' | 'sent'
  /** When that goes or went out */
  at: string | null
}

/** Every article, newest first, with how its email stands now. Puts one that went out from Resend on the web page (called daily). */
export async function listArticles(): Promise<ArticleRow[]> {
  const rows: ArticleRow[] = []
  // One at a time, because Resend turns away many requests at once
  for (const article of await allArticles()) {
    const { id, label, issue, sentAt, approvedAt } = article
    const row = { id, ...(label ? { label } : {}), headline: issue?.headline ?? '' }
    if (sentAt || !article.broadcastId) {
      rows.push({ ...row, state: sentAt ? 'sent' : 'draft', at: sentAt ?? null })
      continue
    }
    try {
      const broadcast = await broadcastFor(article)
      // Resend's own types leave out some of these
      const status: string | undefined = broadcast?.status
      await followEmail(article, broadcast)
      if (broadcast && status === 'sent') {
        const at = new Date(broadcast.sent_at ?? Date.now()).toISOString()
        await updatePage(() => matchSent(id))
        await changeArticle(id, (now) => ({ ...now, sentAt: at }))
        rows.push({ ...row, state: 'sent', at })
      } else if (broadcast && status === 'scheduled') rows.push({ ...row, state: 'scheduled', at: broadcast.scheduled_at })
      else if (isOut(article, broadcast)) rows.push({ ...row, state: 'sent', at: approvedAt ?? null })
      else rows.push({ ...row, state: 'draft', at: null })
    } catch (error) {
      // The rest of the page shouldn't wait for this
      console.error('[article] not checked against Resend:', error instanceof Error ? error.message : error)
      rows.push({ ...row, state: approvedAt ? 'scheduled' : 'draft', at: null })
    }
  }
  return rows
}

export interface EmailView {
  id: string
  label: string
  headline: string
  draft: Review['draft']
  /** The draft was made before the latest changes or another newsletter went out first, or there is none */
  behind: boolean
  /** It went out, or may have. It can't change any more. */
  out: boolean
}

/** The email of the article that leads, or null without one */
export async function viewLead(listId: string | null): Promise<EmailView | null> {
  const article = await leadArticle()
  if (!article) return null
  const [broadcast, saved] = await Promise.all([broadcastFor(article), getSavedIssue(article.id)])
  await followEmail(article, broadcast)
  return {
    id: article.id,
    label: article.label ?? '',
    headline: article.issue?.headline ?? '',
    draft: broadcast && draftView(broadcast, listId, saved, article.address),
    behind: broadcast?.status !== 'draft' || article.version !== (await versionFor(article, saved)) || (await isMisnumbered((await connect()).resend, broadcast.id)),
    out: isOut(article, broadcast),
  }
}

/** The article that leads a newsletter nobody has sent yet. Fails when Resend can't say. */
export async function unsentLead(): Promise<Article | null> {
  const lead = await leadArticle()
  return lead && isWritten(lead.issue) && !isOut(lead, await broadcastFor(lead)) ? lead : null
}

/** The same, or null when Resend can't say, since it may have gone out */
export const waitingLead = (): Promise<Article | null> => unsentLead().catch(() => null)

/** A survey of newer news follows an article that went out. Never throws. */
export async function passLead(): Promise<void> {
  try {
    const lead = await leadArticle()
    if (lead?.sentAt || (lead?.broadcastId && (await broadcastFor(lead))?.status === 'sent')) await dropLead()
  } catch (error) {
    console.error('[article] the last one still leads:', error instanceof Error ? error.message : error)
  }
}

// ---------------------------------------------------------------------------
// After the tone has changed
// ---------------------------------------------------------------------------

/** What Distill wrote for the next newsletter can be written again. Someone's own words are theirs to change. */
export async function canRewrite(): Promise<boolean> {
  const lead = await leadArticle()
  return lead ? lead.issue?.by === 'distill' && (await waitingLead()) !== null : canRewriteLatest()
}

/** Writes the next newsletter's article, or its survey, again from the same news. Sends nothing. Answers with the article's id, if it is one. */
export async function rewrite(origin: string): Promise<string | null> {
  const lead = await leadArticle()
  if (!lead) {
    await rewriteLatest(origin)
    return null
  }
  if (!lead.issue || lead.issue.by === 'person') throw new NewsletterError("This article was written outside Distill, so Distill can't write it again.")
  if (lead.issue.report) return writeTrendsArticle(lead.id, lead.issue.report, origin)
  return writeArticle(lead.id, { topic: lead.issue.topic, chosen: lead.issue.market.slice(0, 1), series: lead.issue.series }, origin)
}
