import { eq, inArray, lt, notLike, or } from 'drizzle-orm'
import { db } from '../db'
import { settings } from '../schema'
import { deleteSecretSetting, getSecretSetting, setSecretSetting } from '../secrets'
import { PaperOptionsSchema, type PaperOptions } from './options'
import type { Printed } from './render'

/** What is kept about the paper: its settings, where its figures come from, and the last one that was made */

const OPTIONS = 'daily_paper'
const SOURCE = 'daily_paper_figures_url'
const LAST = 'daily_paper_last'
const SENT = 'daily_paper_sent'
const TOLD = 'daily_paper_told'
const COVERED = 'daily_paper_covered'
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

export interface Saved extends Printed {
  day: string
  madeAt: string
  /** The articles in it */
  urls: string[]
}

export const saveLast = ({ pictures, ...paper }: Saved) => put(LAST, JSON.stringify({ ...paper, pictures: pictures.map(({ id, png }) => ({ id, png: png.toString('base64') })) }))

export async function getLast(): Promise<Saved | null> {
  const saved = await get(LAST)
  if (!saved) return null
  try {
    const { pictures, ...paper } = JSON.parse(saved)
    return { ...paper, pictures: pictures.map(({ id, png }: { id: string; png: string }) => ({ id, png: Buffer.from(png, 'base64') })) }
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

/** True for one caller at a time, and for none once the day is done: Vercel can call a job twice */
export async function claimDay(day: string, now: Date): Promise<boolean> {
  const value = `${day} ${now.toISOString()}`
  const cutOff = `${day} ${new Date(now.getTime() - CLAIM_LASTS).toISOString()}`
  const claimed = await db
    .insert(settings)
    .values({ key: SENT, value })
    // "done" sorts after every time
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() }, setWhere: or(notLike(settings.value, `${day} %`), lt(settings.value, cutOff)) })
    .returning({ key: settings.key })
  return claimed.length > 0
}

export const releaseDay = async (): Promise<void> => void (await db.delete(settings).where(eq(settings.key, SENT)))

/** Everyone has it. The next paper starts where this one ended. */
export async function finishDay(day: string, to: Date): Promise<void> {
  await Promise.all([put(SENT, `${day} done`), put(COVERED, to.toISOString())])
}

export async function getCovered(): Promise<Date | null> {
  const at = new Date((await get(COVERED)) ?? '')
  return Number.isNaN(at.getTime()) ? null : at
}
