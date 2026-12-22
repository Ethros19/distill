import { sql } from 'drizzle-orm'
import { db } from './db'
import type { LLMProvider } from './llm/provider'
import type { LLMSignal } from './llm/types'
import { WORK_SOURCES } from './source-roles'

/**
 * Match work the team already has (Linear) to signals. This runs after the
 * signals exist, so work can show what is in hand but never creates a signal.
 */

/** Work items offered to the model per signal */
const CANDIDATES = 30
/** Fetched before comments on the same ticket are merged */
const FETCHED = 80
const MAX_MATCHES = 5

export interface WorkItem {
  id: string
  title: string
  summary: string
}

/** A ticket's number, when the text starts with one: "[ABC-12] Title" */
export function ticketOf(rawContent: string): string | null {
  return rawContent.match(/^\[([A-Z][A-Z0-9]*-\d+)\]/)?.[1] ?? null
}

/** First line, without the brackets around the ticket number */
export function workTitle(rawContent: string): string {
  const first = rawContent.split('\n')[0].trim()
  return first.replace(/^\[([A-Z][A-Z0-9]*-\d+)\]\s*/, '$1: ').replace(/: Comment:?$/, ' (comment)').slice(0, 200)
}

/** One entry per ticket, preferring the ticket itself over a comment on it */
export function onePerTicket(rows: { id: string; raw: string; summary: string | null }[]): WorkItem[] {
  const seen = new Map<string, { id: string; raw: string; summary: string | null }>()
  for (const row of rows) {
    const key = ticketOf(row.raw) ?? row.id
    const held = seen.get(key)
    const isComment = (raw: string) => /^\[[^\]]+\] Comment/.test(raw)
    // Setting an existing key keeps its place in the ranking
    if (!held || (isComment(held.raw) && !isComment(row.raw))) seen.set(key, row)
  }
  return [...seen.values()].map((r) => ({ id: r.id, title: workTitle(r.raw), summary: (r.summary ?? '').slice(0, 400) }))
}

const SEARCH_SYSTEM_PROMPT = `You write search phrases to find a team's existing work items in their tracker. For each numbered signal, give 8 phrases of 2 or 3 words that a ticket title about solving that problem would contain. Vary the wording: use the names of features and the different terms a team might use. Every word of a phrase must appear in a ticket for it to be found, so keep phrases short and leave out company names.

Respond with ONLY a JSON object, with every signal number as a key:
{"1": ["export timeout", "slow exports"], "2": ["..."]}`

function readJson(text: string): Record<string, unknown> {
  const json = text.match(/\{[\s\S]*\}/)?.[0]
  if (!json) throw new Error('The AI answer held no JSON')
  return JSON.parse(json)
}

async function searchPhrases(signals: LLMSignal[], provider: LLMProvider): Promise<{ signal: number; phrase: string }[]> {
  const prompt = signals.map((s, i) => `${i + 1}. ${s.statement}\nNeeded: ${s.suggested_action}`).join('\n\n')
  const answer = readJson(await provider.generateText({ system: SEARCH_SYSTEM_PROMPT, prompt, quality: 'fast' }))
  return signals.flatMap((_, i) => {
    const phrases = answer[String(i + 1)]
    return (Array.isArray(phrases) ? phrases : []).slice(0, 10).map((phrase) => ({ signal: i, phrase: String(phrase) }))
  })
}

/** Search all work, whatever its age. A phrase found in the title counts most. */
async function findCandidates(signals: LLMSignal[], provider: LLMProvider): Promise<WorkItem[][]> {
  const phrases = await searchPhrases(signals, provider)
  if (phrases.length === 0) return signals.map(() => [])
  const sources = sql.join(WORK_SOURCES.map((s) => sql`${s}`), sql`, `)
  const result = await db.execute(sql`
    with phrases as (
      select signal, plainto_tsquery('english', phrase) as query
      from jsonb_to_recordset(${JSON.stringify(phrases)}::jsonb) as p(signal int, phrase text)
    ),
    docs as materialized (
      select id, created_at,
        setweight(to_tsvector('english', left(split_part(raw_content, E'\\n', 1), 300)), 'A') ||
        setweight(to_tsvector('english', coalesce(summary, '')), 'C') as words
      from inputs where status = 'processed' and source in (${sources})
    ),
    scored as (
      select signal, docs.id, sum(ts_rank(words, query)) as score, max(created_at) as created_at
      from phrases join docs on docs.words @@ phrases.query
      group by signal, docs.id
    ),
    ranked as (
      select signal, id, row_number() over (partition by signal order by score desc, created_at desc) as place from scored
    )
    select ranked.signal, inputs.id, left(inputs.raw_content, 300) as raw, inputs.summary
    from ranked join inputs using (id) where place <= ${FETCHED} order by ranked.signal, place`)
  const rows = result.rows as { signal: number; id: string; raw: string; summary: string | null }[]
  return signals.map((_, i) => onePerTicket(rows.filter((row) => row.signal === i)).slice(0, CANDIDATES))
}

const MATCH_SYSTEM_PROMPT = `You match a team's existing work items to product signals, so the team can see what is already in hand.

A work item matches a signal only if finishing it would directly address the problem in the signal, or clearly part of it. Sharing a topic, feature area or keyword is NOT a match. Most items offered will not match, and an empty list is a good answer.

List at most ${MAX_MATCHES} per signal, closest first.

Respond with ONLY a JSON object, with every signal number as a key:
{"1": ["1.3", "1.7"], "2": []}`

/** Read the model's answer, keeping only items that were offered for that signal */
export function parseMatches(text: string, candidates: WorkItem[][]): string[][] {
  const parsed = readJson(text)
  return candidates.map((items, s) => {
    const refs = parsed[String(s + 1)]
    if (!Array.isArray(refs)) return []
    const byRef = new Map(items.map((item, i) => [`${s + 1}.${i + 1}`, item.id]))
    const ids = refs.map((ref) => byRef.get(String(ref))).filter((id): id is string => Boolean(id))
    return [...new Set(ids)].slice(0, MAX_MATCHES)
  })
}

/** Ids of matching work for each signal, in the same order as the signals */
export async function matchRelatedWork(signals: LLMSignal[], provider: LLMProvider): Promise<string[][]> {
  if (signals.length === 0) return []
  const candidates = await findCandidates(signals, provider)
  if (candidates.every((items) => items.length === 0)) return signals.map(() => [])

  const prompt = signals
    .map((signal, s) => {
      const items = candidates[s].map((item, i) => `${s + 1}.${i + 1} ${item.title} | ${item.summary}`).join('\n')
      return `SIGNAL ${s + 1}: ${signal.statement}\nNeeded: ${signal.suggested_action}\nWork items:\n${items || '(none)'}`
    })
    .join('\n\n')
  return parseMatches(await provider.generateText({ system: MATCH_SYSTEM_PROMPT, prompt, quality: 'best' }), candidates)
}
