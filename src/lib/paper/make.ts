import { getWorkspaceProfile } from '../company-config'
import { shortName } from '../digest'
import { sendNotice, sendPaper, type SendResult } from '../email'
import { getLLMProviderAsync } from '../llm/provider-factory'
import type { LLMProvider } from '../llm/provider'
import { getStreams } from '../stream-config'
import { getWordingRules } from '../wording-settings'
import { loadNews, writeNews, type News } from './news'
import { renderPaper } from './render'
import { addTold, claimDay, getOptions, getSource, getTold, releaseDay, saveLast, type FiguresSource, type Saved } from './store'
import { readTicker } from './ticker'
import { dueEdition, editionNow, type Edition } from './when'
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

/** Collects, writes and prints one paper, and keeps it as the last one made. One part that fails doesn't take the others with it. */
export async function makePaper(edition: Edition, now = new Date()): Promise<Saved> {
  const [options, source, told, profile, streams, wording, provider] = await Promise.all([getOptions(), getSource(), getTold(), getWorkspaceProfile(), getStreams(), getWordingRules(), getLLMProviderAsync()])
  const company = shortName(profile.companyName)
  const labels = new Map(streams.map((s) => [s.id, s.label]))
  const subjectOf = (stream: string | null) => (stream && labels.get(stream)) || 'Other news'
  const about = [profile.companyName, profile.productContext].filter(Boolean).join('\n')

  const articles = await loadNews(new Date(now.getTime() - edition.span * DAY - SLACK), told)
  const [news, ticker, work] = await Promise.allSettled([writeNews(articles, { provider, about, wording, subjectOf }), figures(source, edition), workLines(edition, options.waiting, provider, wording)])
  const missing: string[] = []
  const got = <T>(part: PromiseSettledResult<T>, without: T, says: string): T => {
    if (part.status === 'fulfilled') return part.value
    console.error(`[paper] ${says}`, reason(part.reason))
    missing.push(says)
    return without
  }
  const paper = {
    name: options.name,
    edition,
    company,
    subjectOf,
    news: got<News>(news, { lead: null, second: null, stories: [], also: [] }, 'The news is missing today, because it could not be written.'),
    ticker: got(ticker, null, 'The figures are missing today, because they did not arrive.'),
    work: got(work, null, 'The work is missing today, because Linear did not answer.'),
    missing,
  }
  const { lead, second, stories, also } = paper.news
  const urls = [lead, second, ...stories, ...also].flatMap((s) => s?.url ?? [])
  const moved = paper.work ? paper.work.moved.length + paper.work.waiting.length : 0
  if (urls.length === 0 && moved === 0 && !paper.ticker) throw new PaperError(missing.length > 0 ? missing.join(' ') : 'There is nothing to print yet. Add feeds under Sources, or connect Linear.')

  const saved = { ...renderPaper(paper), day: edition.day, madeAt: now.toISOString(), urls }
  await saveLast(saved)
  return saved
}

/** One made by hand, to read or to test. It sends nothing. */
export const makeNow = async (now = new Date()) => makePaper(editionNow(now, await getOptions()), now)

export interface RunResult extends SendResult {
  /** Why there was no paper to send */
  skipped?: 'off' | 'not today' | 'already sent'
}

/** The daily run: makes the paper that is due and hands it to Resend, which delivers it at the chosen hour. Never throws. */
export async function sendDuePaper(origin: string, now = new Date()): Promise<RunResult> {
  const nobody = { sent: false, recipients: [] }
  let readers: string[] = []
  let claimed = false
  try {
    const options = await getOptions()
    if (!options.on || options.readers.length === 0) return { ...nobody, skipped: 'off' }
    const due = dueEdition(now, options)
    if (!due) return { ...nobody, skipped: 'not today' }
    if (!(await claimDay(due.day))) return { ...nobody, skipped: 'already sent' }
    claimed = true
    readers = options.readers
    const paper = await makePaper(due, now)
    const result = await sendPaper(paper, options.name, readers, { at: due.sendAt, once: due.day })
    if (result.recipients.length === 0) throw new Error(result.error ?? 'Nobody got it')
    // It is on its way by now, so a problem here mustn't look as if it isn't
    await addTold(paper.urls).catch((error) => console.error('[paper] stories not marked as told:', reason(error)))
    return result
  } catch (error) {
    const says = reason(error)
    console.error('[paper] not sent:', says)
    if (claimed) {
      await releaseDay().catch(() => {})
      // Silence would look like a quiet day
      await sendNotice(readers, { subject: 'No paper today', lines: ['Distill could not make today’s paper.', error instanceof PaperError ? says : 'You can try again under Publish.'], link: `${origin}/dashboard/publish/paper`, label: 'Open the paper' })
    }
    return { ...nobody, error: says }
  }
}
