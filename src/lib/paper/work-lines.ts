import { z } from 'zod'
import type { LLMProvider } from '../llm/provider'
import { WORK_SYSTEM_PROMPT, buildWorkPrompt } from '../llm/paper-prompt'
import { plainWords } from '../topic-issue'
import { readJson } from '../topic-writer'
import type { WorkGroup, WorkItem } from './work'

export interface WorkLine {
  text: string
  items: WorkItem[]
}
export interface WorkSection {
  state: string
  finished: boolean
  lines: WorkLine[]
  hidden: number
}

const MAX_TEXT = 130
/** More than this in one line can't be the same piece of work */
const MAX_IDS = 8

const LinesSchema = z.object({ lines: z.array(z.object({ ids: z.array(z.string()).min(1).max(MAX_IDS), text: z.string().trim().min(1).max(MAX_TEXT) })) })

/** The AI's lines, put back in their groups. Throws when one is missing, used twice, made up, or mixes groups. */
export function parseLines(answer: string, groups: WorkGroup[]): WorkSection[] {
  const { lines } = LinesSchema.parse(readJson(answer))
  const left = new Map(groups.flatMap((group) => group.items.map((item) => [item.id, { item, group }] as const)))
  const sections = groups.map(({ state, finished, hidden }) => ({ state, finished, hidden, lines: [] as WorkLine[] }))
  for (const { ids, text } of lines) {
    const found = ids.map((id) => {
      const known = left.get(id)
      if (!known) throw new Error(`${id} is not on the list, or is used twice`)
      left.delete(id)
      return known
    })
    if (found.some(({ group }) => group !== found[0].group)) throw new Error(`${ids.join(', ')} are not in the same group`)
    sections[groups.indexOf(found[0].group)].lines.push({ text: plainWords(text).replace(/\s+/g, ' ').replace(/\.$/, ''), items: found.map(({ item }) => item) })
  }
  if (left.size > 0) throw new Error(`${[...left.keys()].join(', ')} missing`)
  return sections
}

/** The titles as they are, for when the AI can't be used */
export const asTitles = (groups: WorkGroup[]): WorkSection[] => groups.map(({ items, ...group }) => ({ ...group, lines: items.map((item) => ({ text: item.title, items: [item] })) }))

/** Titles in plain words. Never throws: the titles themselves are the fallback. */
export async function plainLines(groups: WorkGroup[], provider: LLMProvider, wording: string): Promise<WorkSection[]> {
  const issues = groups.flatMap(({ state, finished, items }) => items.map(({ id, title }) => ({ id, title, group: finished ? 'Finished' : state })))
  if (issues.length === 0) return asTitles(groups)
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return parseLines(await provider.generateText({ system: WORK_SYSTEM_PROMPT + wording, prompt: buildWorkPrompt(issues), quality: 'best' }), groups)
    } catch (error) {
      console.error(`[paper] wording of the work, try ${attempt}:`, error instanceof Error ? error.message : error)
    }
  }
  return asTitles(groups)
}
