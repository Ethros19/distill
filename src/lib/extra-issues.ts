import { createHash } from 'node:crypto'
import { allExtras, addExtra, asNewsletter, changeExtra, dropExtra, getExtra, type ExtraIssue } from './extra-store'
import type { LoadedIssue } from './issue-file'
import { dropEdit } from './last-edit'
import { followBroadcast, matchSent } from './issues'
import type { LLMProvider } from './llm/provider'
import { getLLMProviderAsync } from './llm/provider-factory'
import {
  NewsletterError, REPLACED_ISSUE, broadcastName, broadcastOf, call, connect, draftView, ensureSegment, find, fromFile, isSettled, lastSignoff, sendApproved, sendTest, signer, updatePage, voice, withPicture, withSeries, withWords,
  type Broadcast, type PictureChange, type Review,
} from './newsletter'
import { dropIssue, forgetPage, getSavedIssue, saveIssue, type SavedIssue } from './page-store'
import { quarterLabel, type Quarter } from './quarter'
import { topicPicture, type StoryPicture } from './story-pictures'
import type { TopicIssue, TopicWords } from './topic-issue'
import { TopicError, writeTopicIssue, type Voice } from './topic-writer'
import { writeTrendsIssue } from './trend-issue'
import { getReport } from './trends'
import { buildExtraLetter, getEmailDesign, pageOf } from './weekly-email'

/**
 * Issues beside the weekly one. They go to the same list, with the same steps:
 * Distill only ever makes a draft, and a person sends it.
 */

const MISSING = 'This issue has been deleted.'
const SETTLED = "This issue has already been sent or scheduled, so it can't be changed."
const UNWRITTEN = 'Write a subject line and a story first.'

/** Everything readers would notice, so a draft from before a change can be told apart */
async function versionFor({ id, label, issue }: ExtraIssue, { take, takeHeading, by }: SavedIssue): Promise<string> {
  const address = isWritten(issue) ? await pageOf(id, asNewsletter(issue)) : null
  return createHash('sha256').update(JSON.stringify([label, issue?.savedAt, take, takeHeading, by?.id, ...(address ? [address] : [])])).digest('hex')
}

const isWritten = (issue: TopicIssue | null): issue is TopicIssue => Boolean(issue?.headline && issue.story)

/** Resend no longer has one that was approved here. It may have been sent, and nobody should get it twice, unless its time hasn't come yet. */
export const mayBeSent = ({ approvedAt, goesAt }: ExtraIssue) => Boolean(approvedAt) && !(goesAt && Date.parse(goesAt) > Date.now())

const isOut = (extra: ExtraIssue, broadcast: Broadcast | null) => Boolean(extra.sentAt) || (broadcast ? isSettled(broadcast.status) : mayBeSent(extra))

/** Keeps its web page in step with the email, also when that was deleted in Resend before its time */
async function followEmail(extra: ExtraIssue, broadcast: Broadcast | null): Promise<void> {
  if (broadcast) await updatePage(() => followBroadcast(extra.id, broadcast))
  else if (extra.approvedAt && !isOut(extra, null)) {
    await updatePage(async () => {
      await followBroadcast(extra.id, { status: 'canceled', scheduled_at: null, sent_at: null })
      // Remembered, so it isn't taken for sent once the time has passed
      await changeExtra(extra.id, (now) => (now.broadcastId === extra.broadcastId ? { ...now, approvedAt: undefined, goesAt: undefined } : null))
    })
  }
}

async function broadcastFor({ broadcastId }: ExtraIssue): Promise<Broadcast | null> {
  if (!broadcastId) return null
  const { resend } = await connect()
  return find(() => resend.broadcasts.get(broadcastId))
}

/** The issue, as long as it can still change */
async function open(id: string): Promise<ExtraIssue> {
  const extra = await getExtra(id)
  if (!extra) throw new NewsletterError(MISSING)
  if (isOut(extra, await broadcastFor(extra))) throw new NewsletterError(SETTLED)
  return extra
}

/** was: the version of the issue that was read, or null when there was none */
async function saveContent(id: string, was: string | null, issue: TopicIssue): Promise<void> {
  if (!(await changeExtra(id, (now) => ((now.issue?.savedAt ?? null) === was ? { ...now, issue } : null)))) throw new NewsletterError(REPLACED_ISSUE)
}

export { addExtra as startExtra }

/** Makes its draft in Resend, or brings that up to date. Sends nothing. */
export async function draftExtra(id: string, origin: string): Promise<void> {
  const extra = await getExtra(id)
  if (!extra) throw new NewsletterError(MISSING)
  if (!isWritten(extra.issue)) throw new NewsletterError(UNWRITTEN)
  const connection = await connect()
  const { resend } = connection
  const [saved, existing] = await Promise.all([getSavedIssue(id), broadcastFor(extra)])
  if (isOut(extra, existing)) throw new NewsletterError(SETTLED)
  const letter = await buildExtraLetter(extra, extra.issue, origin)
  const content = await broadcastOf(letter, connection, await ensureSegment(resend))
  const version = await versionFor(extra, saved)
  const { address } = letter
  // Resend doesn't change one that was cancelled
  if (existing?.status === 'draft') {
    await call(() => resend.broadcasts.update(existing.id, content))
    await changeExtra(id, (now) => ({ ...now, version, address, approvedAt: undefined, goesAt: undefined }))
  } else {
    const made = await call(() => resend.broadcasts.create({ ...content, name: broadcastName(letter) }))
    await changeExtra(id, (now) => ({ ...now, broadcastId: made.id, version, address, approvedAt: undefined, goesAt: undefined }))
  }
}

/** After words that took time to make: they are saved, so a problem in Resend mustn't look as if they are lost. The page then offers to create the draft. */
async function tryDraft(id: string, origin: string): Promise<void> {
  try {
    await draftExtra(id, origin)
  } catch (error) {
    console.error('[extra issue] draft not made:', error instanceof Error ? error.message : error)
  }
}

/** An issue that isn't finished has nothing to draft yet */
async function follow(id: string, origin: string): Promise<void> {
  if (isWritten((await getExtra(id))?.issue ?? null)) await draftExtra(id, origin)
}

/** The title that readers see in place of the newsletter's name */
export async function nameExtra(id: string, label: string, origin: string): Promise<void> {
  await open(id)
  if (!(await changeExtra(id, (now) => ({ ...now, label })))) throw new NewsletterError(MISSING)
  await follow(id, origin)
}

/** The weekly one says how a person signs off. Before there is one, the last special issue does. */
const usualSignoff = async (): Promise<string> => (await lastSignoff()) || ((await allExtras()).find((e) => e.issue?.signoff)?.issue?.signoff ?? '')

/** An empty page, for a person to write */
export async function startBlank(id: string): Promise<void> {
  const { label, issue: before } = await open(id)
  if (before) throw new NewsletterError(REPLACED_ISSUE)
  const now = new Date().toISOString()
  await saveContent(id, null, {
    topic: label, headline: '', preview: '', intro: '', story: '', nearby: '', moment: '', links: '', signoff: await usualSignoff(),
    questions: [], market: [], sources: [], check: [], by: 'person', writtenAt: now, savedAt: now,
  })
}

/** Distill writes it from published articles, about a topic */
export const writeExtra = (id: string, topic: string, origin: string): Promise<void> => writeInto(id, origin, (known, provider) => writeTopicIssue(topic, known, provider, []))

/** The same, about what the quarter's report on the Trends page found */
export async function writeExtraTrends(id: string, quarter: Quarter, origin: string): Promise<void> {
  const report = await getReport(quarter)
  if (!report) throw new NewsletterError(`The Macro Trend Report for ${quarterLabel(quarter)} hasn't been written yet.`)
  await writeInto(id, origin, (known, provider) => writeTrendsIssue(report, known, provider))
}

/** What a person wrote about something else still stands */
async function writeInto(id: string, origin: string, write: (known: Voice, provider: LLMProvider) => Promise<Omit<TopicIssue, 'signoff'>>): Promise<void> {
  const { issue: before } = await open(id)
  const [known, provider, signoff] = await Promise.all([voice(), getLLMProviderAsync(), before?.signoff || usualSignoff()])
  try {
    const issue = await write(known, provider)
    // Writing takes a few minutes, and it may have gone out meanwhile
    await open(id)
    await saveContent(id, before?.savedAt ?? null, { ...issue, series: before?.series, moment: before?.moment ?? '', signoff })
    await forgetPage(id)
  } catch (error) {
    if (error instanceof TopicError) throw new NewsletterError(error.message)
    throw error
  }
  await tryDraft(id, origin)
}

/** An issue that was written outside Distill */
export async function loadExtra(id: string, loaded: LoadedIssue, userId: string, origin: string): Promise<void> {
  const { issue: before } = await open(id)
  const { issue, take, takeHeading, by } = await fromFile(loaded, userId)
  await saveContent(id, before?.savedAt ?? null, issue)
  await forgetPage(id)
  if (take) await saveIssue(id, { ...(await getSavedIssue(id)), take, takeHeading, by })
  await tryDraft(id, origin)
}

/** was: the version that the person changed */
export async function saveExtraWords(id: string, words: TopicWords, was: string, origin: string): Promise<void> {
  const { issue } = await open(id)
  if (!issue || issue.savedAt !== was) throw new NewsletterError(REPLACED_ISSUE)
  await saveContent(id, was, withWords(issue, words))
  await follow(id, origin)
}

export async function changeExtraPicture(id: string, change: PictureChange, was: string, origin: string): Promise<void> {
  const { issue } = await open(id)
  if (!issue || issue.savedAt !== was) throw new NewsletterError(REPLACED_ISSUE)
  if (change === 'draw' && !isWritten(issue)) throw new NewsletterError(UNWRITTEN)
  await saveContent(id, was, await withPicture(issue, change))
  await follow(id, origin)
}

export async function changeExtraSeries(id: string, series: string | null, was: string, origin: string): Promise<void> {
  const { issue } = await open(id)
  if (!issue || issue.savedAt !== was) throw new NewsletterError(REPLACED_ISSUE)
  await saveContent(id, was, await withSeries(issue, series))
  await follow(id, origin)
}

/** The author's own words. Empty takes them out. */
export async function saveExtraTake(id: string, take: string, origin: string, by: { id: string; name: string } | null, heading: string): Promise<void> {
  await open(id)
  const saved = await getSavedIssue(id)
  await saveIssue(id, { ...saved, take: take || undefined, takeHeading: (take && heading) || undefined, by: take && by ? await signer(by, saved.by) : undefined })
  await follow(id, origin)
}

/** Its draft, to these addresses only */
export async function testExtra(id: string, to: string[], origin: string): Promise<number> {
  const extra = await getExtra(id)
  if (!extra) throw new NewsletterError(MISSING)
  return sendTest(await broadcastFor(extra), to, origin)
}

/** A person has read this version and says to send it, now or at a set time */
export async function approveExtra(id: string, version: string, at?: string): Promise<void> {
  const extra = await getExtra(id)
  if (!extra) throw new NewsletterError(MISSING)
  const { resend } = await connect()
  const behind = async () => {
    const [now, saved] = await Promise.all([getExtra(id), getSavedIssue(id)])
    return !now || now.version !== (await versionFor(now, saved))
  }
  await sendApproved(resend, await broadcastFor(extra), version, behind, { id, leads: Boolean(extra.address), at })
  // It is on its way, whatever happens to the record of it
  await updatePage(() => changeExtra(id, (now) => ({ ...now, approvedAt: new Date().toISOString(), goesAt: at })))
}

/** Deletes one that hasn't been sent, with its take and its draft in Resend */
export async function deleteExtra(id: string): Promise<void> {
  const extra = await getExtra(id)
  if (!extra) return
  const [broadcast, saved] = await Promise.all([broadcastFor(extra), getSavedIssue(id)])
  if (isOut(extra, broadcast)) throw new NewsletterError("This issue has already been sent or scheduled, so it can't be deleted.")
  if (saved.page) throw new NewsletterError('This issue is on the web page. Unpublish it there first.')
  if (broadcast?.status === 'draft') {
    const { resend } = await connect()
    await find(() => resend.broadcasts.remove(broadcast.id))
  }
  await dropExtra(id)
  await dropIssue(id)
  await dropEdit(id)
}

/** The waiting drafts go to the list that was just chosen */
export async function moveExtras(): Promise<void> {
  const { resend } = await connect()
  const segmentId = await ensureSegment(resend)
  for (const extra of await allExtras()) {
    try {
      const broadcast = extra.sentAt ? null : await broadcastFor(extra)
      if (broadcast?.status === 'draft' && broadcast.segment_id !== segmentId) await call(() => resend.broadcasts.update(broadcast.id, { segmentId }))
    } catch (error) {
      // The list was chosen all the same. This one can't be sent until it has it, and its page says so.
      console.error('[extra issue] list not changed:', error instanceof Error ? error.message : error)
    }
  }
}

export interface ExtraRow {
  id: string
  label: string
  headline: string
  state: 'draft' | 'scheduled' | 'sent'
  /** When it goes or went out */
  at: string | null
}

/** Every extra issue, newest first, with how its email stands now. Puts one that went out from Resend on the web page (called daily). */
export async function listExtras(): Promise<ExtraRow[]> {
  const rows: ExtraRow[] = []
  // One at a time, because Resend turns away many requests at once
  for (const extra of await allExtras()) {
    const { id, label, issue, sentAt, approvedAt } = extra
    const row = { id, label, headline: issue?.headline ?? '' }
    if (sentAt || !extra.broadcastId) {
      rows.push({ ...row, state: sentAt ? 'sent' : 'draft', at: sentAt ?? null })
      continue
    }
    try {
      const broadcast = await broadcastFor(extra)
      // Resend's own types leave out some of these
      const status: string | undefined = broadcast?.status
      await followEmail(extra, broadcast)
      if (broadcast && status === 'sent') {
        const at = new Date(broadcast.sent_at ?? Date.now()).toISOString()
        await updatePage(() => matchSent(id))
        await changeExtra(id, (now) => ({ ...now, sentAt: at }))
        rows.push({ ...row, state: 'sent', at })
      } else if (broadcast && status === 'scheduled') rows.push({ ...row, state: 'scheduled', at: broadcast.scheduled_at })
      else if (isOut(extra, broadcast)) rows.push({ ...row, state: 'sent', at: approvedAt ?? null })
      else rows.push({ ...row, state: 'draft', at: null })
    } catch (error) {
      // The weekly issue shows on the same page, and shouldn't wait for this
      console.error('[extra issue] not checked against Resend:', error instanceof Error ? error.message : error)
      rows.push({ ...row, state: approvedAt ? 'scheduled' : 'draft', at: null })
    }
  }
  return rows
}

export interface ExtraView {
  id: string
  label: string
  issue: (TopicIssue & { picture?: StoryPicture }) | null
  /** It has a subject and a story, so it can be drafted */
  written: boolean
  draft: Review['draft']
  /** The draft was made before the latest changes, or there is none */
  behind: boolean
  /** It went out, or may have. It can't change any more. */
  out: boolean
  take: Pick<NonNullable<Review['draft']>, 'take' | 'takeHeading' | 'takeBy'>
}

export async function viewExtra(id: string, listId: string | null): Promise<ExtraView | null> {
  const extra = await getExtra(id)
  if (!extra) return null
  const [broadcast, saved, design] = await Promise.all([broadcastFor(extra), getSavedIssue(id), getEmailDesign()])
  await followEmail(extra, broadcast)
  const { label, issue } = extra
  const picture = issue && topicPicture(issue, design, '')
  return {
    id,
    label,
    issue: issue && { ...issue, ...(picture ? { picture } : {}) },
    written: isWritten(issue),
    draft: broadcast && draftView(broadcast, listId, saved, extra.address),
    behind: broadcast?.status !== 'draft' || extra.version !== (await versionFor(extra, saved)),
    out: isOut(extra, broadcast),
    take: { take: saved.take ?? '', takeHeading: saved.takeHeading ?? '', takeBy: saved.by ? { id: saved.by.id, name: saved.by.name } : null },
  }
}

/** The ones still to go out. Those that went out are under Sent. */
export const unsentExtras = (rows: ExtraRow[]): ExtraRow[] => rows.filter((r) => r.state !== 'sent')
