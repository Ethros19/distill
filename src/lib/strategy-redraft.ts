import { z } from 'zod'
import { getWorkspaceProfile } from './company-config'
import { getLLMProviderAsync } from './llm/provider-factory'
import { STRATEGY_SYSTEM_PROMPT, buildStrategyPrompt } from './llm/strategy-prompt'
import { STRATEGY_MAX } from './strategy'
import { getWordingRules } from './wording-settings'

const text = z.string().trim().default('')
const list = z.array(z.string().trim()).default([]).transform((lines) => lines.filter(Boolean))
const AnswerSchema = z.object({ why: text, how: text, what: text, audience: text, themes: list, voice: list, avoid: list, questions: list })

export interface Redraft {
  strategy: string
  /** What the person could add to make it better */
  questions: string[]
}

/** Markdown, for the editor. Parts the notes said nothing about are left out. */
export function parseRedraft(answer: string): Redraft {
  const { questions, ...a } = AnswerSchema.parse(JSON.parse(answer.match(/\{[\s\S]*\}/)?.[0] ?? 'null'))
  const bullets = (lines: string[]) => lines.map((line) => `- ${line}`).join('\n')
  const strategy = [
    ['Why we exist', a.why],
    ['How we do it', a.how],
    ['What we do', a.what],
    ['Who we talk to', a.audience],
    ['What we stand for', bullets(a.themes)],
    ['How we sound', bullets(a.voice)],
    ['What we avoid', bullets(a.avoid)],
  ]
    .filter(([, body]) => body)
    .map(([heading, body]) => `## ${heading}\n\n${body}`)
    .join('\n\n')
  if (!strategy) throw new Error('The redraft was empty')
  return { strategy: strategy.slice(0, STRATEGY_MAX), questions: questions.slice(0, 3) }
}

/** Saves nothing: the person reads it and decides */
export async function redraftStrategy(notes: string): Promise<Redraft> {
  const [{ companyName }, provider, wording] = await Promise.all([getWorkspaceProfile(), getLLMProviderAsync(), getWordingRules()])
  return parseRedraft(await provider.generateText({ system: STRATEGY_SYSTEM_PROMPT + wording, prompt: buildStrategyPrompt(notes, companyName), quality: 'best' }))
}
