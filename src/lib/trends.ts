import { and, eq, gte, inArray, like, lt } from 'drizzle-orm'
import { z } from 'zod'
import { getWorkspaceProfile } from './company-config'
import { db } from './db'
import type { LLMProvider } from './llm/provider'
import { getLLMProviderAsync } from './llm/provider-factory'
import { MIN_WEEKS, REPORT_SYSTEM_PROMPT, WEEK_SYSTEM_PROMPT, buildReportPrompt, buildWeekPrompt } from './llm/trends-prompt'
import type { SynthesisInput } from './llm/types'
import { WEEK, finishedWeeks, mondayOf, previousQuarter, quarterOf, weekId, weeksOf, type Quarter } from './quarter'
import { settings, signals, syntheses } from './schema'
import { getStreams } from './stream-config'
import { loadMarket } from './synthesis'
import { getWordingRules } from './wording-settings'

/**
 * The quarterly report on slow changes. Each week is condensed to notes once
 * and kept, so weeks stay comparable and a report never has to read a whole
 * quarter of news in one go.
 */

export const DIRECTIONS = ['growing', 'fading', 'new', 'turning'] as const

export interface WeekNotes {
  week: string
  /** How many inputs were read */
  read: number
  developments: { subject: string; text: string; inputs: string[] }[]
}

/** One note a trend rests on, kept in the report so it can always be checked */
interface Evidence {
  week: string
  text: string
  inputs: string[]
}

export interface Trend {
  title: string
  direction: (typeof DIRECTIONS)[number]
  what: string
  why: string
  action: string
  evidence: Evidence[]
  /** Ids of the company's own signals */
  signals: string[]
}

export interface TrendReport {
  quarter: Quarter
  writtenAt: string
  /** The Mondays it covers */
  weeks: string[]
  /** How many inputs those weeks held */
  read: number
  bottomLine: string
  sinceLast: string
  trends: Trend[]
  watch: { text: string; evidence: Evidence[] }[]
}

const line = z.string().trim().min(1)
const refs = z.array(z.string()).default([])
const WeekSchema = z.object({ developments: z.array(z.object({ subject: line, text: line, inputs: refs })) })
const ReportSchema = z.object({
  bottom_line: line,
  since_last: z.string().trim().default(''),
  trends: z.array(
    z.object({ title: line, direction: z.enum(DIRECTIONS), what: line, why: line, action: z.string().trim().default(''), evidence: refs, signals: refs }),
  ),
  watch: z.array(z.object({ text: line, evidence: refs })).default([]),
})

function readJson(text: string): unknown {
  const json = text.match(/\{[\s\S]*\}/)?.[0]
  if (!json) throw new Error('The answer held no JSON')
  return JSON.parse(json)
}

/** A development that names no input it was given is dropped */
export function parseWeek(text: string, week: string, market: SynthesisInput[]): WeekNotes {
  const known = new Set(market.map((i) => i.id))
  const developments = WeekSchema.parse(readJson(text))
    .developments.map((d) => ({ ...d, inputs: [...new Set(d.inputs)].filter((id) => known.has(id)) }))
    .filter((d) => d.inputs.length > 0)
  if (developments.length === 0) throw new Error(`The notes for the week of ${week} held nothing that could be traced`)
  return { week, read: market.length, developments }
}

/** Evidence is looked up, never taken on trust. A trend not seen in enough weeks is dropped. */
export function parseReport(text: string, weeks: WeekNotes[], signalIds: string[]): Pick<TrendReport, 'bottomLine' | 'sinceLast' | 'trends' | 'watch'> {
  const parsed = ReportSchema.parse(readJson(text))
  const notes = new Map<string, Evidence>(weeks.flatMap(({ week, developments }) => developments.map((d, i) => [`${week}#${i + 1}`, { week, text: d.text, inputs: d.inputs }] as const)))
  const look = (list: string[]) =>
    [...new Set(list)].flatMap((ref) => notes.get(ref) ?? []).sort((a, b) => a.week.localeCompare(b.week))
  const trends = parsed.trends
    .map((t) => ({ ...t, evidence: look(t.evidence), signals: [...new Set(t.signals)].flatMap((ref) => signalIds[Number(ref.replace(/^S/, '')) - 1] ?? []) }))
    .filter((t) => new Set(t.evidence.map((e) => e.week)).size >= MIN_WEEKS)
  if (trends.length === 0) throw new Error(`No trend was found in at least ${MIN_WEEKS} weeks`)
  return {
    bottomLine: parsed.bottom_line,
    sinceLast: parsed.since_last,
    trends,
    watch: parsed.watch.map((w) => ({ ...w, evidence: look(w.evidence) })).filter((w) => w.evidence.length > 0),
  }
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

const REPORT = 'trend_report_'
const NOTES = 'trend_week_'

async function save(key: string, saved: WeekNotes | TrendReport): Promise<void> {
  const value = JSON.stringify(saved)
  await db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } })
}

export async function getReport(quarter: Quarter): Promise<TrendReport | null> {
  const [row] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, REPORT + quarter))
  return row ? (JSON.parse(row.value) as TrendReport) : null
}

/** Quarters that have a report, newest first */
export async function listReports(): Promise<Quarter[]> {
  const rows = await db.select({ key: settings.key }).from(settings).where(like(settings.key, `${REPORT.replaceAll('_', '\\_')}%`))
  return rows.map((r) => r.key.slice(REPORT.length)).sort().reverse()
}

async function getNotes(weeks: Date[]): Promise<WeekNotes[]> {
  if (weeks.length === 0) return []
  const rows = await db.select({ value: settings.value }).from(settings).where(inArray(settings.key, weeks.map((w) => NOTES + weekId(w))))
  return rows.map((r) => JSON.parse(r.value) as WeekNotes).sort((a, b) => a.week.localeCompare(b.week))
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

/** Weeks read side by side in one step. Each holds up to a few hundred articles. */
const WEEKS_AT_ONCE = 4

async function aboutCompany() {
  const [{ companyName, productContext }, streams] = await Promise.all([getWorkspaceProfile(), getStreams()])
  const topics = streams.map((s) => `- ${s.label}${s.description ? `: ${s.description}` : ''}`)
  return { productContext, about: [companyName, `Topics they follow:\n${topics.join('\n')}`].filter(Boolean).join('\n') }
}

async function noteWeek(monday: Date, about: string, wording: string, provider: LLMProvider): Promise<void> {
  const week = weekId(monday)
  const market = await loadMarket(monday, new Date(monday.getTime() + WEEK), provider.maxReadChars)
  const notes =
    market.length === 0
      ? { week, read: 0, developments: [] }
      : parseWeek(await provider.generateText({ system: WEEK_SYSTEM_PROMPT + wording, prompt: buildWeekPrompt(market, about), quality: 'best' }), week, market)
  await save(NOTES + week, notes)
}

export type Step =
  /** Weeks were noted. Call again to go on. */
  | { status: 'reading'; ready: number; total: number }
  | { status: 'written'; quarter: Quarter }
  /** Not enough of the quarter has passed, or too little came in */
  | { status: 'too-early'; weeks: number }

/** A run on Monday morning reads the week before, so a week's own runs start a day in */
const readBy = (monday: Date) => new Date(monday.getTime() + WEEK / 7)

/** The company's own signals. A week that was run again counts once, by its last run, or the same signal would come back in other words. */
export async function loadSignals(weeks: Date[]): Promise<{ id: string; statement: string; week: string }[]> {
  const rows = await db
    .select({ id: signals.id, statement: signals.statement, synthesisId: syntheses.id, periodEnd: syntheses.periodEnd })
    .from(signals)
    .innerJoin(syntheses, eq(signals.synthesisId, syntheses.id))
    .where(and(gte(syntheses.periodEnd, readBy(weeks[0])), lt(syntheses.periodEnd, new Date(readBy(weeks[weeks.length - 1]).getTime() + WEEK))))
  return lastRuns(rows).map(({ id, statement, week }) => ({ id, statement, week }))
}

/** Only what each week's last run found, with that week */
export function lastRuns<T extends { synthesisId: string; periodEnd: Date }>(rows: T[]): (T & { week: string })[] {
  const lastRun = new Map<string, T>()
  const dated = rows.map((row) => ({ ...row, week: weekId(mondayOf(new Date(row.periodEnd.getTime() - WEEK / 7))) }))
  for (const row of dated) {
    if (row.periodEnd > (lastRun.get(row.week)?.periodEnd ?? new Date(0))) lastRun.set(row.week, row)
  }
  return dated.filter((row) => lastRun.get(row.week)?.synthesisId === row.synthesisId)
}

const withNews = (notes: WeekNotes[]) => notes.filter((n) => n.read > 0).length

/** One step of a report, short enough for one request: a few weeks of notes, or the report itself */
export async function stepReport(quarter: Quarter, now = new Date()): Promise<Step> {
  const weeks = finishedWeeks(quarter, now)
  if (weeks.length < MIN_WEEKS) return { status: 'too-early', weeks: weeks.length }

  const notes = await getNotes(weeks)
  const missing = weeks.filter((w) => !notes.some((n) => n.week === weekId(w)))
  const [provider, wording, { about, productContext }] = await Promise.all([getLLMProviderAsync(), getWordingRules(), aboutCompany()])

  if (missing.length > 0) {
    const batch = missing.slice(0, WEEKS_AT_ONCE)
    const done = await Promise.allSettled(batch.map((w) => noteWeek(w, about, wording, provider)))
    const failed = done.filter((d) => d.status === 'rejected')
    failed.forEach((d) => console.error('[trends] noting a week failed:', d.reason instanceof Error ? d.reason.message : d.reason))
    if (failed.length === batch.length) throw failed[0].reason
    return { status: 'reading', ready: notes.length + batch.length - failed.length, total: weeks.length }
  }
  if (withNews(notes) < MIN_WEEKS) return { status: 'too-early', weeks: withNews(notes) }

  const [found, last] = await Promise.all([loadSignals(weeks), getReport(previousQuarter(quarter))])
  const answer = await provider.generateText({
    system: REPORT_SYSTEM_PROMPT + wording,
    prompt: buildReportPrompt({
      weeks: notes,
      signals: found,
      about,
      productContext,
      last: last?.trends.map((t) => t.title),
    }),
    quality: 'deep',
  })
  await save(REPORT + quarter, {
    quarter,
    writtenAt: now.toISOString(),
    weeks: notes.map((n) => n.week),
    read: notes.reduce((sum, n) => sum + n.read, 0),
    ...parseReport(answer, notes, found.map((s) => s.id)),
  })
  return { status: 'written', quarter }
}

/** Days after a quarter in which the daily job writes its report. Later it takes a person, so one that keeps failing isn't paid for every day. */
const WRITE_WITHIN = 10 * (WEEK / 7)

/** A report written before its quarter ended is only a preview of it */
export const isComplete = (report: TrendReport) => report.weeks.length === weeksOf(report.quarter).length

/**
 * What the daily job works on: last quarter's report until it is complete,
 * otherwise the notes of this quarter as its weeks end.
 */
export async function nextTrendWork(now = new Date()): Promise<Quarter | null> {
  const current = quarterOf(now)
  const last = previousQuarter(current)
  if (now.getTime() - weeksOf(current)[0].getTime() < WRITE_WITHIN) {
    const report = await getReport(last)
    if (!report || !isComplete(report)) return last
  }
  const weeks = finishedWeeks(current, now)
  return (await getNotes(weeks)).length < weeks.length ? current : null
}

/** Works through what is due, and stops in time for the request to finish. The next day goes on from there. */
export async function runTrends(now = new Date(), budgetMs = 120_000): Promise<Step | null> {
  const started = Date.now()
  let step: Step | null = null
  while (Date.now() - started < budgetMs) {
    const quarter = await nextTrendWork(now)
    if (!quarter) break
    step = await stepReport(quarter, now)
    if (step.status !== 'reading') break
  }
  return step
}
