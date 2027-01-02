import { unstable_cache } from 'next/cache'
import { allArticles, mayBeSent } from './article-store'
import { OUT, numbersFor } from './issue-numbers'
import { asRead, currentList } from './newsletter'
import { NAME_START, NewsletterError, allBroadcasts, call, connect, find } from './resend'

/** Newsletters that went out. Resend has the record: Distill only keeps track of its articles and the current survey. */

export interface SentRow {
  /** Its broadcast in Resend */
  id: string
  /** Its name in Resend, which can be from before the subject changed */
  name: string
  at: string | null
  /** Missing for what went to the same list from outside Distill */
  number?: number
  /** The title it had in place of the newsletter's name */
  label?: string
  /** The id of an article whose email was deleted in Resend, which now only Distill has */
  only?: string
}

/** Every one, newest first. Leaves out what the company sends from Resend to other lists. */
export async function listSent(): Promise<SentRow[]> {
  const { resend } = await connect()
  const [list, articles, broadcasts] = await Promise.all([currentList(), allArticles(), allBroadcasts(resend)])
  const numbers = await numbersFor(broadcasts, articles)
  const numbered = (id: string) => (numbers.has(id) ? { number: numbers.get(id) } : {})
  const ours = new Map(articles.flatMap(({ broadcastId, label }) => (broadcastId ? [[broadcastId, label] as const] : [])))
  const rows: SentRow[] = []
  for (const { id, name, segment_id, status, sent_at } of broadcasts) {
    if (!OUT.includes(status) || !(ours.has(id) || name?.startsWith(NAME_START) || (list && segment_id === list))) continue
    const label = ours.get(id)
    rows.push({ id, name: (name ?? '').replace(NAME_START, ''), at: sent_at ? new Date(sent_at).toISOString() : null, ...numbered(id), ...(label ? { label } : {}) })
  }
  const inResend = new Set(broadcasts.map((b) => b.id))
  for (const article of articles) {
    const { id, broadcastId, label, issue, sentAt, approvedAt } = article
    if (!broadcastId || inResend.has(broadcastId) || !(sentAt || mayBeSent(article))) continue
    rows.push({ id: broadcastId, name: issue?.headline ?? label ?? '', at: sentAt ?? approvedAt ?? null, ...numbered(broadcastId), ...(label ? { label } : {}), only: id })
  }
  // One on its way has no time yet, and is the newest
  return rows.sort((a, b) => (b.at ?? '9').localeCompare(a.at ?? '9'))
}

/** The list has no subjects, and each takes a request. One that went out never changes, so it is asked for once. */
const subjectOf = unstable_cache(
  async (id: string): Promise<string> => {
    const { resend } = await connect()
    return (await call(() => resend.broadcasts.get(id))).subject ?? ''
  },
  ['sent-subject'],
)

/** With the subject that readers saw */
export async function withSubjects(rows: SentRow[]): Promise<(SentRow & { subject: string })[]> {
  const done: (SentRow & { subject: string })[] = []
  // One at a time, because Resend turns away many requests at once
  for (const row of rows) {
    const subject = row.at && !row.only ? await subjectOf(row.id).catch(() => '') : ''
    done.push({ ...row, subject: subject || row.name || row.label || 'No subject' })
  }
  return done
}

export interface SentIssue extends SentRow {
  subject: string
  from: string
  html: string | null
}

/** One of those, as it went out. Null for any other broadcast. */
export async function getSent(id: string): Promise<SentIssue | null> {
  const row = (await listSent()).find((r) => r.id === id && !r.only)
  if (!row) return null
  const { resend } = await connect()
  const broadcast = await find(() => resend.broadcasts.get(id))
  return broadcast && { ...row, subject: broadcast.subject ?? row.name, from: broadcast.from ?? '', html: broadcast.html ? asRead(broadcast.html) : null }
}

/** What to show when Resend can't be read */
export function sentProblem(error: unknown): string {
  if (error instanceof NewsletterError) return error.message
  console.error('[sent issues]', error)
  return "Couldn't reach Resend. Reload the page to try again."
}
