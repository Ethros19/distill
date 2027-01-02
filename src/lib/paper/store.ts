import { and, eq, inArray, like, lt, or } from 'drizzle-orm'
import { db } from '../db'
import { settings } from '../schema'
import { deleteSecretSetting, getSecretSetting, setSecretSetting } from '../secrets'
import { versionOf, type Issue } from './issue'
import { PaperOptionsSchema, type PaperOptions } from './options'
import type { Printed } from './render'

/** What is kept about the paper: its settings, where its figures come from, and the last one that was made */

const OPTIONS = 'daily_paper'
const SOURCE = 'daily_paper_figures_url'
const LAST = 'daily_paper_last'
const SENT = 'daily_paper_sent'
const TOLD = 'daily_paper_told'
const COVERED = 'daily_paper_covered'
const COUNT = 'daily_paper_count'
const KEY = 'api_key_paper_figures'

/** Enough that a story which stays in the feeds isn't told twice */
const MAX_TOLD = 200

const get = async (key: string): Promise<string | null> => (await db.select({ value: settings.value }).from(settings).where(eq(settings.key, key)))[0]?.value ?? null
const put = async (key: string, value: string): Promise<void> => void (await db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } }))

export async function getOptions(): Promise<PaperOptions> {
  const saved = await get(OPTIONS)
  try {
    return PaperOptionsSchema.parse(saved ? JSON.parse(saved) : {})
  } catch {
    // Off, rather than to the wrong people
    console.error('[paper] the saved settings are not valid, so the paper is off')
    return PaperOptionsSchema.parse({})
  }
}

export const saveOptions = (options: PaperOptions) => put(OPTIONS, JSON.stringify(options))

export interface FiguresSource {
  address: string
  key: string | null
}

export async function getSource(): Promise<FiguresSource | null> {
  const address = await get(SOURCE)
  return address ? { address, key: await getSecretSetting(KEY) } : null
}

/** key: undefined keeps the saved one, but only for the same server, so it can never be sent to another */
export async function saveSource(address: string, key?: string): Promise<void> {
  const old = await get(SOURCE)
  if (!address || (key === undefined && old && new URL(old).host !== new URL(address).host)) await deleteSecretSetting(KEY)
  if (address && key) await setSecretSetting(KEY, key)
  if (address) await put(SOURCE, address)
  else await db.delete(settings).where(inArray(settings.key, [SOURCE]))
}

/** Its version comes first, on a line of its own, so that the database can compare it */
const written = (issue: Issue) =>
  `${versionOf(issue)}\n${JSON.stringify({ ...issue, line: issue.line?.toString('base64'), reports: issue.reports.map((r) => ({ ...r, picture: r.picture && { ...r.picture, png: r.picture.png.toString('base64') } })) })}`

export const saveIssue = (issue: Issue) => put(LAST, written(issue))

/** Saves it over this version only. False when someone else was first. */
export async function replaceIssue(version: string, issue: Issue): Promise<boolean> {
  const saved = await db
    .update(settings)
    .set({ value: written(issue), updatedAt: new Date() })
    .where(and(eq(settings.key, LAST), like(settings.value, `${version}\n%`)))
    .returning({ key: settings.key })
  return saved.length > 0
}

/** The last paper that was made. Null too for one from before papers were kept in parts. */
export async function getIssue(): Promise<Issue | null> {
  try {
    const saved = (await get(LAST)) ?? 'null'
    const issue = JSON.parse(saved.slice(saved.indexOf('\n') + 1))
    if (!Array.isArray(issue?.reports)) return null
    return { ...issue, number: issue.number ?? (await nextNumber()), line: issue.line ? Buffer.from(issue.line, 'base64') : null, reports: issue.reports.map((r: { picture: { png: string } | null }) => ({ ...r, picture: r.picture && { ...r.picture, png: Buffer.from(r.picture.png, 'base64') } })) }
  } catch {
    return null
  }
}

/** The paper as a page of its own, with its pictures in it */
export const asPage = ({ html, pictures }: Printed) => pictures.reduce((page, { id, png }) => page.replaceAll(`"cid:${id}"`, `"data:image/png;base64,${png.toString('base64')}"`), html)

export async function getTold(): Promise<string[]> {
  try {
    return JSON.parse((await get(TOLD)) ?? '[]')
  } catch {
    return []
  }
}

export const addTold = async (urls: string[]) => put(TOLD, JSON.stringify([...new Set([...urls, ...(await getTold())])].slice(0, MAX_TOLD)))

/** Longer than a run can last, so a claim this old is from one that was cut off */
const CLAIM_LASTS = 10 * 60 * 1000

/** Such a day waits for a person */
const HELD = 'held'

/** True for one caller at a time, and for none once the day or a later one is done: Vercel can call a job twice. held: also takes a day that waits for a person. */
export async function claimDay(day: string, now: Date, held = false): Promise<boolean> {
  const value = `${day} ${now.toISOString()}`
  const cutOff = `${day} ${new Date(now.getTime() - CLAIM_LASTS).toISOString()}`
  const claimed = await db
    .insert(settings)
    .values({ key: SENT, value })
    // Every earlier day sorts before it. "done" and "held" sort after every time.
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() }, setWhere: or(lt(settings.value, cutOff), ...(held ? [eq(settings.value, `${day} ${HELD}`)] : [])) })
    .returning({ key: settings.key })
  return claimed.length > 0
}

/** Free to be tried again. It stays the latest day, so an earlier one that has gone out can't go out twice. 0 sorts before every time. */
export const releaseDay = (day: string): Promise<void> => put(SENT, `${day} 0`)

/** Made, but nobody gets it until a person sends it */
export const holdDay = (day: string): Promise<void> => put(SENT, `${day} ${HELD}`)

export type DayState = 'done' | 'held' | 'open'
/** done: also when a later day is under way, because papers don't go back in time */
export async function dayState(day: string): Promise<DayState> {
  const value = (await get(SENT)) ?? ''
  return value === `${day} done` || value.slice(0, day.length) > day ? 'done' : value === `${day} ${HELD}` ? 'held' : 'open'
}

/** Everyone has it. The next paper starts where this one ended, and has the number after it. */
export async function finishDay(day: string, to: Date, number: number): Promise<void> {
  await Promise.all([put(SENT, `${day} done`), put(COVERED, to.toISOString()), put(COUNT, String(number))])
}

/** The number of the next paper to go out. The ones before they were counted stand as one. */
export async function nextNumber(): Promise<number> {
  return (Number(await get(COUNT)) || ((await get(COVERED)) ? 1 : 0)) + 1
}

export async function getCovered(): Promise<Date | null> {
  const at = new Date((await get(COVERED)) ?? '')
  return Number.isNaN(at.getTime()) ? null : at
}
