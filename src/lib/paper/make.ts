import { getWorkspaceProfile } from '../company-config'
import { shortName } from '../digest'
import { sendNotice, sendPaper, type SendResult } from '../email'
import { getLLMProviderAsync } from '../llm/provider-factory'
import type { LLMProvider } from '../llm/provider'
import { getStreams } from '../stream-config'
import { getWordingRules } from '../wording-settings'
import { fromNews, isSending, reportsIn, toPaper, versionOf, waitingFor, type Issue } from './issue'
import { loadNews, printPicture, writeNews, type News } from './news'
import { loadNotes, toldAs, writeNotes } from './notes'
import { drawLine } from './pictures'
import { renderPaper } from './render'
import { addTold, claimDay, dayState, finishDay, getCovered, getIssue, getOptions, getSource, getTold, holdDay, nextNumber, releaseDay, replaceIssue, saveIssue, type FiguresSource } from './store'
import { hourLabel } from './options'
import { readTicker } from './ticker'
import { clock, dueEdition, editionNow, type Edition } from './when'
import { readWork, type Work } from './work'
import { plainLines } from './work-lines'

/** For reasons a person can act on */
export class PaperError extends Error {}

const DAY = 24 * 60 * 60 * 1000
/** Feeds aren't fetched at the same minute each day */
const SLACK = 2 * 60 * 60 * 1000

const reason = (error: unknown) => (error instanceof Error ? error.message : 'Unknown error')

async function figures(source: FiguresSource | null, edition: Edition) {
  return source ? readTicker(source.address, source.key, edition) : null
}

async function workLines(edition: Edition, waiting: string[], provider: LLMProvider, wording: string) {
  const work: Work | null = await readWork(edition, waiting)
  if (!work) return null
  // What only just got there is in the first list
  const moved = new Set(work.moved.flatMap((g) => g.items.map((i) => i.id)))
  const left = work.waiting.map((g) => ({ ...g, items: g.items.filter((i) => !moved.has(i.id)) })).filter((g) => g.items.length + g.hidden > 0)
  const [movedLines, waitingLines] = await Promise.all([plainLines(work.moved, provider, wording), plainLines(left, provider, wording)])
  return { moved: movedLines, waiting: waitingLines, dated: work.dated, undated: work.undated }
}

const CHANGED = 'The paper changed since you opened this page. Look at it again first.'

/**
 * Collects and writes one paper, and keeps it as the last one made. One part
 * that fails doesn't take the others with it. over: the version it takes the
 * place of, so that nobody's changes are lost. Without it, it replaces any.
 */
export async function makePaper(edition: Edition, now = new Date(), over?: string): Promise<Issue> {
  const [options, number, source, told, profile, streams, wording, provider] = await Promise.all([getOptions(), nextNumber(), getSource(), getTold(), getWorkspaceProfile(), getStreams(), getWordingRules(), getLLMProviderAsync()])
  const company = shortName(profile.companyName)
  const labels = new Map(streams.map((s) => [s.id, s.label]))
  const subjectOf = (stream: string | null) => (stream && labels.get(stream)) || 'Other news'
  const about = [profile.companyName, profile.productContext].filter(Boolean).join('\n')

  const since = new Date(now.getTime() - edition.span * DAY - SLACK)
  const articles = await loadNews(since, told, edition.span)
  const [news, ticker, work, notes] = await Promise.allSettled([
    writeNews(articles, { provider, about, wording, subjectOf }),
    figures(source, edition),
    workLines(edition, options.waiting, provider, wording),
    loadNotes(since, told, options.timeZone).then((heard) => writeNotes(heard, { provider, about, wording })),
  ])
  const missing: string[] = []
  const got = <T>(part: PromiseSettledResult<T>, without: T, says: string): T => {
    if (part.status === 'fulfilled') return part.value
    console.error('[paper]', says, reason(part.reason))
    missing.push(says)
    return without
  }
  const arrived = got(ticker, null, 'The figures are missing today, because they did not arrive.')
  const issue: Issue = await fitPictures({
    ...fromNews(got<News>(news, { lead: null, second: null, stories: [], also: [] }, 'The news is missing today, because it could not be written.')),
    name: options.name,
    edition: { ...edition, from: edition.from.toISOString(), to: edition.to.toISOString() },
    company,
    subjects: { ...Object.fromEntries(labels), '': subjectOf(null) },
    out: [],
    madeAt: now.toISOString(),
    edits: 0,
    number,
    ticker: arrived,
    // Without it, the graph has bars instead
    line: arrived?.chart ? await drawLine(arrived.chart.days.map((d) => d.value)).catch((error) => (console.error('[paper] graph not drawn:', reason(error)), null)) : null,
    work: got(work, null, 'The work is missing today, because Linear did not answer.'),
    notes: got(notes, [], 'What came up in your calls and emails is missing today, because it could not be written.').map((n, i) => ({ ...n, id: `note-${i + 1}` })),
    missing,
  })
  const moved = issue.work ? issue.work.moved.length + issue.work.waiting.length : 0
  if (issue.reports.length + issue.briefs.length + issue.notes!.length + moved === 0 && !issue.ticker) throw new PaperError(missing.length > 0 ? missing.join(' ') : 'There is nothing to print yet. Add feeds under Sources, or connect Linear.')
  if (over === undefined) await saveIssue(issue)
  else if (!(await replaceIssue(over, issue))) throw new PaperError(CHANGED)
  return issue
}

/** Also the ones a person left out: they were seen, so they aren't offered again */
const toldIn = ({ reports, briefs, notes = [] }: Issue) => [...[...reports, ...briefs].flatMap((a) => a.url || []), ...notes.map(toldAs)]

/** Changes the paper that was last made. Throws when it is not the one the person saw, or has gone out. by: null when nobody changed it, such as for newer facts. */
export async function changeIssue(version: string, by: string | null, change: (issue: Issue) => Issue): Promise<Issue> {
  const issue = await getIssue()
  if (!issue || versionOf(issue) !== version) throw new PaperError(CHANGED)
  if (issue.sentAt) throw new PaperError('This paper has gone out, so it can’t be changed.')
  const saved = { ...(await fitPictures(change(issue))), edits: issue.edits + 1, ...(by === null ? {} : { by }) }
  // Printing a picture can take seconds, in which someone else may have changed or sent it
  if (!(await replaceIssue(version, saved))) throw new PaperError(CHANGED)
  return saved
}

/** The lead's picture is printed wider than the others. One that moved is printed again; if that fails, it stays as it was. */
async function fitPictures(issue: Issue): Promise<Issue> {
  const [lead] = reportsIn(issue)
  const reports = await Promise.all(
    issue.reports.map(async (r) => {
      const size = r === lead ? 'lead' : 'story'
      if (!r.picture?.from || r.picture.size === size || issue.out.includes(r.id)) return r
      const printed = await printPicture(r.picture.from, size, r.publication)
      // Its first time, so there is nothing to fall back on
      if (!printed && r.picture.png.length === 0) throw new PaperError('That picture can’t be printed. Use a PNG or JPEG, not much taller than wide.')
      return { ...r, picture: printed ?? r.picture }
    }),
  )
  return { ...issue, reports }
}

/**
 * Hands it to Resend. It is locked first, so that everybody gets the same
 * paper, and opened again when nobody got it.
 */
async function handOver(issue: Issue, name: string, readers: string[], at: Date, now: Date): Promise<SendResult> {
  const to = waitingFor(issue, readers)
  const going: Issue = { ...issue, edits: issue.edits + 1, sentAt: issue.sentAt ?? now.toISOString(), sendingAt: now.toISOString(), arrivesAt: issue.arrivesAt ?? new Date(Math.max(at.getTime(), now.getTime())).toISOString(), got: issue.got ?? [], partly: true }
  if (!(await replaceIssue(versionOf(issue), going))) throw new PaperError(CHANGED)
  const result = await sendPaper(renderPaper(toPaper(issue)), name, to, { at, once: issue.edition.day })
  const got = [...going.got!, ...result.recipients]
  const after: Issue = got.length === 0 ? { ...issue, edits: going.edits + 1 } : { ...going, edits: going.edits + 1, sendingAt: undefined, got, partly: Boolean(result.error) }
  // It is on its way by now, so a problem here mustn't look as if it isn't
  await replaceIssue(versionOf(going), after).catch((error) => console.error('[paper] not marked as sent:', reason(error)))
  return result
}

const finish = ({ edition, ...issue }: Issue) =>
  Promise.all([finishDay(edition.day, new Date(edition.to), issue.number), addTold(toldIn({ edition, ...issue }))]).catch((error) => console.error('[paper] not marked as sent:', reason(error)))

const isEmpty = ({ news: { lead, also }, notes, work, ticker }: ReturnType<typeof toPaper>) => !lead && also.length === 0 && !notes?.length && !ticker && !work?.moved.length && !work?.waiting.length

/**
 * Sends the paper a person has just read to every reader who hasn't got it: at
 * its hour, or at once when that has passed. to: the readers they were asked about.
 */
export async function sendByHand(version: string, to: string[], now = new Date()): Promise<{ recipients: string[]; at: Date | null }> {
  const [issue, options] = await Promise.all([getIssue(), getOptions()])
  if (!issue || versionOf(issue) !== version) throw new PaperError(CHANGED)
  if (waitingFor(issue, options.readers).join() !== to.join()) throw new PaperError('The readers changed since you opened this page. Look at who gets it first.')
  if (to.length === 0) throw new PaperError('Add at least one reader first.')
  if (isEmpty(toPaper(issue))) throw new PaperError('There is nothing left in this paper. Put an article back first.')
  const { day } = issue.edition
  const again = Boolean(issue.sentAt)
  if (isSending(issue, now)) throw new PaperError('It is being sent right now. Look again in a few minutes.')
  const held = (await dayState(day)) === 'held'
  if (again ? !issue.partly : !(await claimDay(day, now, true))) throw new PaperError('A paper for this day or a later one has already gone out.')
  const at = clock(day, options.timeZone, options.hour)
  // As it was, so that it is still theirs to send, or the daily run's
  const giveBack = () => (again ? undefined : held ? holdDay(day) : releaseDay(day))
  const { recipients, error } = await handOver(issue, options.name, options.readers, at, now).catch(async (failed) => {
    await giveBack()
    throw failed
  })
  if (recipients.length === 0) {
    await giveBack()
    throw new PaperError(`It wasn’t sent. ${error}`)
  }
  if ((await dayState(day)) !== 'done') await finish(issue)
  if (error) throw new PaperError(`Not everyone got it. Send it again to try the others. ${error}`)
  return { recipients, at: at.getTime() > now.getTime() + 60_000 ? at : null }
}

/** One made by hand, to read or to test. It sends nothing. One that waits for a person is made again for its own day, until that has passed. version: the one on their screen, if there was one. */
export async function makeNow(version: string | null, now = new Date()): Promise<Issue> {
  const [issue, options] = await Promise.all([getIssue(), getOptions()])
  if ((issue ? versionOf(issue) : null) !== version) throw new PaperError(CHANGED)
  const today = editionNow(now, options)
  const waits = issue && !issue.sentAt && issue.edition.day >= today.day && (await dayState(issue.edition.day)) === 'held'
  const edition = waits ? { ...issue.edition, from: new Date(issue.edition.from), to: new Date(issue.edition.to) } : today
  return makePaper(edition, now, version ?? undefined)
}

export interface RunResult extends SendResult {
  /** Why there was no paper to send */
  skipped?: 'off' | 'not today' | 'already sent'
  /** It waits for a person to send it */
  held?: boolean
}

/** The server is cut off after five minutes. This leaves time to send, or to say that there is nothing to send. */
const MAKING = 220_000

async function inTime<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, fail) => (timer = setTimeout(() => fail(new PaperError('Making it took too long.')), ms)))
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}

/**
 * The daily run: makes the paper that is due and hands it to Resend, which
 * delivers it at the chosen hour. It runs twice, so that the second can put
 * right what the first couldn't. Only the last one tells the readers about a
 * problem. With a reviewer, it is only made, and waits for a person to send it.
 * Never throws.
 */
export async function sendDuePaper(origin: string, { now = new Date(), last = false }: { now?: Date; last?: boolean } = {}): Promise<RunResult> {
  const nobody = { sent: false, recipients: [] }
  let told: string[] = []
  let claimed: string | null = null
  const tell = (subject: string, ...lines: string[]) => sendNotice(told, { subject, lines, link: `${origin}/dashboard/publish/paper`, label: 'Open the paper' })
  try {
    const [options, covered] = await Promise.all([getOptions(), getCovered()])
    if (!options.on || options.readers.length === 0) return { ...nobody, skipped: 'off' }
    const due = dueEdition(now, options, covered)
    if (!due) return { ...nobody, skipped: 'not today' }
    if (!(await claimDay(due.day, now))) return { ...nobody, skipped: 'already sent' }
    claimed = due.day
    const { readers, reviewer } = options
    told = reviewer ? [reviewer] : readers
    // One that has reached only some goes to the others as it is, so that everybody has the same paper
    const kept = await getIssue()
    const begun = kept?.sentAt && kept.partly && kept.edition.day === due.day ? kept : null
    const issue = begun ?? (await inTime(makePaper(due, now), MAKING))
    if (reviewer && !begun) {
      const { error } = await tell(`Ready to review: ${renderPaper(toPaper(issue)).subject}`, `Today’s ${options.name} is made. Read it, change what you like, then send it.`, `It arrives at ${hourLabel(options.hour)}, or at once if you send it later than that. Until then, nobody else gets it.`)
      if (error && !last) {
        await releaseDay(due.day)
        return { ...nobody, error }
      }
      await holdDay(due.day)
      return { ...nobody, held: true, error }
    }
    // Resend knows who has this day's paper already, so nobody gets it twice
    const result = await handOver(issue, options.name, readers, due.sendAt, now)
    if (result.recipients.length === 0 && !begun?.got?.length) throw new Error(result.error ?? 'Nobody got it')
    if (result.error && !last) {
      await releaseDay(due.day)
      return result
    }
    await finish(issue)
    if (result.error) await tell('Not everyone got today’s paper', 'Resend refused it for at least one reader.', result.error)
    return result
  } catch (error) {
    const says = reason(error)
    console.error('[paper] not sent:', says)
    if (claimed) {
      await releaseDay(claimed).catch(() => {})
      // Silence would look like a quiet day
      if (last) await tell('No paper today', 'Distill could not make today’s paper.', ...(error instanceof PaperError ? [says] : []), 'The next one will cover today as well.')
    }
    return { ...nobody, error: says }
  }
}
