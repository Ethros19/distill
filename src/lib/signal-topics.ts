import { desc, eq, gte } from 'drizzle-orm'
import { unstable_cache } from 'next/cache'
import { z } from 'zod'
import { getWorkspaceProfile, publicAbout } from './company-config'
import { db } from './db'
import { TOPIC_FROM_SIGNAL_SYSTEM_PROMPT } from './llm/topic-prompt'
import { getLLMProviderAsync } from './llm/provider-factory'
import { WEEK, quarterLabel, weeksOf, type Quarter } from './quarter'
import { signals, syntheses } from './schema'
import { sortSignals } from './signal-ranking'
import { getStreams } from './stream-config'
import { TOPIC_MAX, plainWords } from './topic-issue'
import { readJson } from './topic-writer'
import { getReport, lastRuns, listReports } from './trends'

/** What an extra issue can start from, besides a person's own words */

const RECENT_WEEKS = 3
const MOST = 6
/** Two that share this many themes say the same in other words */
const SAME = 2

export interface StrongSignal {
  id: string
  statement: string
  /** The Monday of the week it was found in */
  week: string
}

const themesOf = (themes: string[] | null) => new Set((themes ?? []).map((t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-')))

/** The strongest of the last few weeks, each once. Not those someone has closed. */
export async function strongSignals(now = new Date()): Promise<StrongSignal[]> {
  const rows = await db
    .select({ id: signals.id, statement: signals.statement, themes: signals.themes, strength: signals.strength, impactScore: signals.impactScore, status: signals.status, synthesisId: syntheses.id, periodEnd: syntheses.periodEnd })
    .from(signals)
    .innerJoin(syntheses, eq(signals.synthesisId, syntheses.id))
    .where(gte(syntheses.periodEnd, new Date(now.getTime() - RECENT_WEEKS * WEEK)))
    .orderBy(desc(syntheses.periodEnd))
  const kept: { row: (typeof rows)[number] & { week: string }; themes: Set<string> }[] = []
  for (const row of sortSignals(lastRuns(rows).filter((r) => r.status !== 'resolved' && r.status !== 'dismissed'), 'impact')) {
    const themes = themesOf(row.themes)
    if (!kept.some((k) => [...themes].filter((t) => k.themes.has(t)).length >= SAME)) kept.push({ row, themes })
    if (kept.length === MOST) break
  }
  return kept.map(({ row: { id, statement, week } }) => ({ id, statement, week }))
}

/** The question behind a signal, for readers. Empty when there is none. A signal can name customers and deals, so it goes no further than this: only the question is written about, after a person has read it. */
export async function topicFromSignal(statement: string): Promise<string> {
  const [profile, streams, provider] = await Promise.all([getWorkspaceProfile(), getStreams(), getLLMProviderAsync()])
  const about = publicAbout(profile.companyName, streams)
  const answer = await provider.generateText({ system: TOPIC_FROM_SIGNAL_SYSTEM_PROMPT, prompt: [about && `THE COMPANY:\n${about}`, `THE SIGNAL:\n${statement}`].filter(Boolean).join('\n\n'), quality: 'best' })
  return plainWords(z.object({ topic: z.string().trim() }).parse(readJson(answer)).topic).slice(0, TOPIC_MAX)
}

/** Each signal is worded once, so the list is there at once from then on */
const wordedOnce = unstable_cache(topicFromSignal, ['signal-topic'])

export interface SignalTopics {
  signals: (StrongSignal & { topic: string })[]
  /** None could be worded, which is not the same as there being none */
  failed: boolean
}

/** The strongest signals that hold a question for readers, with that question. Never throws, because a page can show without it. */
export async function signalTopics(): Promise<SignalTopics> {
  try {
    const strong = await strongSignals()
    const worded = await Promise.allSettled(strong.map((s) => wordedOnce(s.statement)))
    for (const w of worded) if (w.status === 'rejected') console.error('[signal topics]', w.reason)
    return {
      signals: strong.flatMap((s, i) => {
        const w = worded[i]
        return w.status === 'fulfilled' && w.value ? [{ ...s, topic: w.value }] : []
      }),
      failed: strong.length > 0 && worded.every((w) => w.status === 'rejected'),
    }
  } catch (error) {
    console.error('[signal topics]', error)
    return { signals: [], failed: true }
  }
}

/** A Macro Trend Report, as it stands on the Trends page */
export interface ReportChoice {
  quarter: Quarter
  label: string
  trends: string[]
  /** Set while the quarter isn't complete */
  soFar?: { weeks: number; of: number }
}

const NEWEST = 4

export async function reportChoices(): Promise<ReportChoice[]> {
  const reports = await Promise.all((await listReports()).slice(0, NEWEST).map(getReport))
  return reports.flatMap((report) => {
    if (!report) return []
    const [weeks, of] = [report.weeks.length, weeksOf(report.quarter).length]
    return [{ quarter: report.quarter, label: quarterLabel(report.quarter), trends: report.trends.map((t) => t.title), ...(weeks < of ? { soFar: { weeks, of } } : {}) }]
  })
}

export interface StartChoices {
  /** Still on its way when the page shows, because wording them can take a few seconds */
  signals: Promise<SignalTopics>
  reports: ReportChoice[]
}

export async function startChoices(): Promise<StartChoices> {
  const signals = signalTopics()
  return { signals, reports: await reportChoices() }
}

/** For an issue that can't be started again */
export const noChoices = (): StartChoices => ({ signals: Promise.resolve({ signals: [], failed: false }), reports: [] })
