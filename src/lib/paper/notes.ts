import { and, desc, gte, inArray, isNull, notInArray, or } from 'drizzle-orm'
import { z } from 'zod'
import { db } from '../db'
import { readableText } from '../llm/overview-prompt'
import { FIX_NEWS, NOTES_SYSTEM_PROMPT, buildNotesPrompt } from '../llm/paper-prompt'
import type { LLMProvider } from '../llm/provider'
import { inputs } from '../schema'
import { ARTICLE_SOURCES, CONVERSATION_SOURCES, WORK_SOURCES } from '../source-roles'
import { plainWords } from '../topic-issue'
import { readJson, unsourced } from '../topic-writer'

/** What people told the team: its calls, its emails and what was pasted in. Most email is newsletters and pitches, so the AI chooses. */

const DAY = 24 * 60 * 60 * 1000
/** A first import brings in calls from weeks ago */
const OLDEST = 3 * DAY
const MAX_LISTED = 60
const MAX_NOTES = 6
/** A call is notes from start to end. An email says what it is about at the top. */
const MAX_CHARS = { call: 14_000, other: 3_000 }

export interface TeamNote {
  /** The item in Distill it was written from */
  input: string
  headline: string
  text: string
  /** Such as "Call: Budget review, Dec 23" */
  from: string
  /** Where the call's own notes are */
  url: string
}

export interface Heard {
  input: string
  kind: 'call' | 'email' | 'note'
  title: string
  from: string
  url: string
  text: string
}

const oneLine = (text: string) => plainWords(text).replace(/\s+/g, ' ').trim()

/** For one that the AI couldn't write without a mistake, or passed over. Its stored summary was written without the paper's rules on what is private. */
const READ_IT = 'This one could not be summed up reliably, so read it at its source.'

/** How a told one is kept, next to the addresses of the articles */
export const toldAs = ({ input }: Pick<TeamNote, 'input'>) => `note:${input}`

/** Calls first, then the newest. Without articles, work items and posts, which have their own place. */
export async function loadNotes(since: Date, told: string[], timeZone: string): Promise<Heard[]> {
  const rows = await db
    .select({ id: inputs.id, source: inputs.source, contributor: inputs.contributor, content: inputs.rawContent, createdAt: inputs.createdAt, publishedAt: inputs.publishedAt })
    .from(inputs)
    .where(and(gte(inputs.createdAt, since), or(isNull(inputs.publishedAt), gte(inputs.publishedAt, new Date(since.getTime() - OLDEST))), notInArray(inputs.source, [...ARTICLE_SOURCES, ...WORK_SOURCES, 'linkedin']), isNull(inputs.feedUrl)))
    // A full inbox can't push a call off the list
    .orderBy(desc(inArray(inputs.source, CONVERSATION_SOURCES)), desc(inputs.createdAt))
    .limit(MAX_LISTED)
  const seen = new Set(told)
  return rows
    .filter(({ id }) => !seen.has(toldAs({ input: id })))
    .map(({ id, source, contributor, content, createdAt, publishedAt }): Heard => {
      const kind = CONVERSATION_SOURCES.includes(source) ? 'call' : source === 'email' ? 'email' : 'note'
      const at = publishedAt ?? createdAt
      const date = at.toLocaleDateString('en-US', { timeZone, month: 'short', day: 'numeric' })
      const title = oneLine(content.split('\n').find((line) => line.trim()) ?? '').replace(/^Call notes: /, '').slice(0, 120)
      // The name, when there is one, or else the address. Pasted in without either, it is "dashboard".
      const who = contributor === 'dashboard' ? '' : oneLine(contributor.replace(/<[^>]*>/g, '')) || contributor
      const about = source === 'granola' ? title : who
      const from = kind === 'email' ? `Email from ${who}` : `${kind === 'call' ? 'Call' : 'Note'}${about ? `: ${about}` : ''}`
      return { input: id, kind, title, from: `${from.slice(0, 120)}, ${date}`, url: (source === 'granola' && content.match(/^Granola: (https:\/\/notes\.granola\.ai\/[\w/-]+)\s*$/m)?.[1]) || '', text: readableText(content) }
    })
}

const text = (max: number) => z.string().transform(oneLine).pipe(z.string().min(1).max(max))
const NotesSchema = z.object({ notes: z.array(z.object({ note: z.number().int(), headline: text(110), text: text(600) })) })

/** Says nothing about what was in it: a parser quotes the text it stopped at, and this holds what customers said */
function parseNotes(answer: string) {
  try {
    return NotesSchema.parse(readJson(answer)).notes
  } catch {
    throw new Error('The answer about the notes was not the JSON that was asked for')
  }
}

/** Chooses and writes them. Every call gets a place before any email does. Throws when the AI can't be reached. */
export async function writeNotes(heard: Heard[], { provider, about, wording }: { provider: LLMProvider; about: string; wording: string }): Promise<TeamNote[]> {
  if (heard.length === 0) return []
  const prompt = buildNotesPrompt(heard.map((h) => ({ ...h, text: h.text.slice(0, MAX_CHARS[h.kind === 'call' ? 'call' : 'other']) })), about)
  const write = async (again = '') => {
    const notes = parseNotes(await provider.generateText({ system: NOTES_SYSTEM_PROMPT + wording, prompt: prompt + again, quality: 'best' }))
    const used = new Set<number>()
    const written = notes.filter(({ note }) => heard[note - 1] && !used.has(note) && used.add(note)).slice(0, MAX_NOTES)
    const wrong = new Map(
      written.flatMap(({ note, headline, text: words }) => {
        const { title, from, text: source } = heard[note - 1]
        const found = unsourced(`${headline}\n${words}`, [title, from, source])
        return found.length > 0 ? [[note, found] as const] : []
      }),
    )
    const has = new Set(written.map(({ note }) => note))
    const calls = heard.flatMap((h, i) => (h.kind === 'call' ? [i + 1] : []))
    const missed = calls.filter((n) => !has.has(n)).slice(0, Math.max(0, MAX_NOTES - calls.filter((n) => has.has(n)).length))
    return { written, wrong, missed, problems: [...[...wrong].map(([n, found]) => `Note ${n}: not in the note: ${found.join(', ')}`), ...missed.map((n) => `Note ${n} is a call, and has no item`)] }
  }
  let result = await write().catch((error) => {
    console.error('[paper] first try at the notes failed:', error instanceof Error ? error.message : error)
    return null
  })
  if (!result || result.problems.length > 0) {
    const next = await write(FIX_NEWS(result?.problems ?? ['It was not the JSON that was asked for.'])).catch((error) => {
      if (!result) throw error
      return null
    })
    if (next && (!result || next.problems.length <= result.problems.length)) result = next
  }
  const { written, wrong, missed } = result!
  // The last emails make room for calls that were passed over twice
  const others = written.filter(({ note }) => heard[note - 1].kind !== 'call')
  const dropped = new Set(others.slice(Math.max(0, others.length - Math.max(0, written.length + missed.length - MAX_NOTES))))
  return [...written.filter((w) => !dropped.has(w)), ...missed.map((note) => ({ note, headline: '', text: '' }))].map(({ note, headline, text: words }) => {
    const { input, from, url, title } = heard[note - 1]
    return { input, from, url, ...(headline && !wrong.has(note) ? { headline, text: words } : { headline: title, text: READ_IT }) }
  })
}
