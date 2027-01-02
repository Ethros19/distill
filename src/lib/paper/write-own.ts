import { z } from 'zod'
import { getWorkspaceProfile } from '../company-config'
import { FIX_NEWS, WRITE_OWN_SYSTEM_PROMPT, buildOwnPrompt } from '../llm/paper-prompt'
import type { LLMProvider } from '../llm/provider'
import { getLLMProviderAsync } from '../llm/provider-factory'
import { plainWords } from '../topic-issue'
import { readJson, unsourced } from '../topic-writer'
import { getWordingRules } from '../wording-settings'

/** An article of the team's own, written by the AI from what a person gave it. It changes nothing in the paper: the person reads it first. */

export interface Seed {
  /** Kept as they are when the person gave them */
  headline: string
  standfirst: string
  notes: string
  /** What is in the story now, if anything */
  text: string
  lead: boolean
}

export interface OwnArticle {
  headline: string
  standfirst: string
  paragraphs: string[]
  /** Figures and quotes that the person didn't give */
  check: string[]
}

const text = (max: number) => z.string().transform((t) => plainWords(t).replace(/\s+/g, ' ').trim()).pipe(z.string().max(max))
const OwnSchema = z.object({ headline: text(200).default(''), standfirst: text(400).default(''), paragraphs: z.array(text(1200).pipe(z.string().min(1))).min(1).max(6) })

export async function writeOwn(seed: Seed, { provider, about, wording }: { provider: LLMProvider; about: string; wording: string }): Promise<OwnArticle> {
  const prompt = buildOwnPrompt(seed, about)
  const write = async (again = ''): Promise<OwnArticle> => {
    const written = OwnSchema.parse(readJson(await provider.generateText({ system: WRITE_OWN_SYSTEM_PROMPT + wording, prompt: prompt + again, quality: 'best' })))
    const headline = seed.headline || written.headline
    const standfirst = seed.standfirst || (seed.lead ? written.standfirst : '')
    return { headline, standfirst, paragraphs: written.paragraphs, check: unsourced([headline, standfirst, ...written.paragraphs].join('\n'), [seed.headline, seed.standfirst, seed.notes, seed.text, about]) }
  }
  const first = await write().catch((error) => {
    // Says nothing about the answer, which holds what the person wrote
    console.error('[paper] first try at an own article failed:', error instanceof Error ? error.name : 'unknown')
    return null
  })
  if (first && first.check.length === 0) return first
  const next = await write(FIX_NEWS(first ? [`Not in the notes: ${first.check.join(', ')}`] : ['It was not the JSON that was asked for.'])).catch((error) => {
    if (!first) throw error
    return null
  })
  return next && (!first || next.check.length <= first.check.length) ? next : first!
}

export async function writeFromNotes(seed: Seed): Promise<OwnArticle> {
  const [profile, wording, provider] = await Promise.all([getWorkspaceProfile(), getWordingRules(), getLLMProviderAsync()])
  return writeOwn(seed, { provider, wording, about: [profile.companyName, profile.productContext].filter(Boolean).join('\n') })
}
