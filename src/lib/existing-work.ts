import { eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { db } from './db'
import { DOCUMENTS, readDocuments, type TeamDocument } from './documents'
import type { LLMProvider } from './llm/provider'
import { workTitle } from './related-work'
import { inputs, settings } from './schema'

/** Work the team already has: the documents it has made, and its Linear items */

export async function getDocuments(): Promise<TeamDocument[]> {
  const [row] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, DOCUMENTS))
  return readDocuments(row?.value)
}

export async function saveDocuments(documents: TeamDocument[]): Promise<void> {
  const value = JSON.stringify(documents)
  await db
    .insert(settings)
    .values({ key: DOCUMENTS, value })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } })
}

export interface ExistingWork {
  kind: 'document' | 'linear'
  title: string
  url?: string
  summary?: string
}

/** What signals point to, by id. Anything since removed is left out. */
export async function loadExistingWork(ids: string[]): Promise<Map<string, ExistingWork>> {
  if (ids.length === 0) return new Map()
  const [documents, rows] = await Promise.all([
    getDocuments(),
    db.select({ id: inputs.id, rawContent: inputs.rawContent, summary: inputs.summary, notes: inputs.notes }).from(inputs).where(inArray(inputs.id, ids)),
  ])
  return new Map<string, ExistingWork>([
    ...rows.map(({ id, rawContent, summary, notes }) => {
      const url = notes?.match(/^Linear: (https:\/\/linear\.app\/\S+)/)?.[1]
      return [id, { kind: 'linear', title: workTitle(rawContent), ...(url ? { url } : {}), ...(summary ? { summary } : {}) }] as const
    }),
    ...documents.filter((d) => ids.includes(d.id)).map(({ id, title, url, about }) => [id, { kind: 'document', title, url, summary: about }] as const),
  ])
}

export interface Step {
  /** What the step is for */
  about: string
  action: string
}
export interface CheckedStep {
  /** Ids of documents that already do some of it */
  documents: string[]
  action: string
}

const SYSTEM_PROMPT = `You check a team's suggested next steps against documents it has already made, so nobody is told to make something twice.

For each numbered step, find the documents that already are, or already contain, something the step asks someone to write, prepare or collect. Sharing a topic, customer or keyword is NOT enough. Most steps will have none.

Where there are some, rewrite the step:
- Say to use, finish, update or send the document, by its title. Never say to write or create what it already is.
- Keep every other part of the step as it was, with its names, dates and numbers.
- Say only what a document's description says about it. If it is a draft, say to finish it. If the step asks for something the description doesn't mention, say to add that or check for it.
- Keep it about as long as it was, in plain words.

Respond with ONLY a JSON object holding just the steps that have documents:
{"2": {"documents": ["D1"], "action": "..."}}`

const AnswerSchema = z.record(z.string(), z.object({ documents: z.array(z.string()), action: z.string().trim().min(1).max(2000) }))

/** Read the answer, keeping only documents that were offered. A step with none stays as it was. */
export function parseChecked(text: string, steps: Step[], documents: TeamDocument[]): CheckedStep[] {
  const json = text.match(/\{[\s\S]*\}/)?.[0]
  if (!json) throw new Error('The AI answer held no JSON')
  const answer = AnswerSchema.parse(JSON.parse(json))
  return steps.map(({ action }, i) => {
    const found = answer[String(i + 1)]
    const ids = [...new Set(found?.documents ?? [])].flatMap((ref) => documents[Number(ref.match(/^D(\d+)$/)?.[1]) - 1]?.id ?? [])
    return ids.length > 0 ? { documents: ids, action: found.action } : { documents: [], action }
  })
}

/** Which next steps the team's documents already cover, with those steps rewritten to use them */
export async function checkDocuments(steps: Step[], documents: TeamDocument[], provider: LLMProvider): Promise<CheckedStep[]> {
  if (documents.length === 0 || !steps.some((s) => s.action)) return steps.map(({ action }) => ({ documents: [], action }))
  const prompt = [
    `DOCUMENTS ALREADY MADE\n${documents.map((d, i) => `D${i + 1}. ${d.title}: ${d.about}`).join('\n')}`,
    `NEXT STEPS\n${steps.flatMap((s, i) => (s.action ? [`${i + 1}. ${s.action}\n(About: ${s.about})`] : [])).join('\n\n')}`,
  ].join('\n\n')
  return parseChecked(await provider.generateText({ system: SYSTEM_PROMPT, prompt, quality: 'best' }), steps, documents)
}
