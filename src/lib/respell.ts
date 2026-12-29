import type { LLMProvider } from './llm/provider'
import type { Wording } from './wording'

/**
 * Names the AI keeps misspelling because a transcript does. Asking it to write
 * "ProCim" isn't enough: it also tries to keep names as it found them. So a
 * swap that respells a name is made in code, on everything the AI writes.
 * Other swaps change the word, so they stay with the AI, which can fit them to
 * the sentence.
 */

type Swap = Wording['swaps'][number]

const letters = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

/** How many letters differ */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}

/** The same name spelled another way, not a different word */
export function isRespelling({ use, not }: Swap): boolean {
  const [a, b] = [letters(use), letters(not)]
  return use !== not && /\p{Lu}/u.test(use) && a.length > 0 && b.length > 0 && distance(a, b) <= Math.max(1, Math.floor(a.length / 3))
}

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** Changing these would break them */
const ADDRESS = String.raw`https?:\/\/[^\s"'<>)\]]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+`

/** Fixes names in prose, in JSON, and inside slugs such as "prosim_replacement" */
export function respell(text: string, swaps: Swap[]): string {
  return swaps.reduce((done, { use, not }) => {
    const pattern = new RegExp(String.raw`(${ADDRESS})|(?<![\p{L}\p{N}])${escaped(not)}(?![\p{L}\p{N}]|\.[a-z]{2,}\b)`, 'giu')
    return done.replace(pattern, (found: string, address: string | undefined, at: number, all: string) => {
      if (address) return found
      if (found === found.toLowerCase()) {
        // "tailor" can be a word where "Tailor" is a name, so plain lowercase stays
        const inSlug = all[at - 1] === '_' || /[_-]/.test(all[at + found.length] ?? '')
        return inSlug ? use.toLowerCase() : found
      }
      return found === found.toUpperCase() ? use.toUpperCase() : use
    })
  }, text)
}

/** A theme is a label, so the name can stand alone in lowercase */
const inTheme = (theme: string, swaps: Swap[]) => swaps.find(({ not }) => theme === not.toLowerCase())?.use.toLowerCase() ?? respell(theme, swaps)

/** The same provider, with names spelled the company's way in what it writes */
export function withSpelling(provider: LLMProvider, wording: Wording): LLMProvider {
  const swaps = wording.swaps.filter(isRespelling)
  if (swaps.length === 0) return provider
  const fix = (text: string) => respell(text, swaps)
  const themes = (list: string[]) => [...new Set(list.map((theme) => inTheme(theme, swaps)))]
  return {
    maxReadChars: provider.maxReadChars,
    generateText: async (input) => fix(await provider.generateText(input)),
    structure: async (input) => {
      const found = await provider.structure(input)
      return { ...found, summary: fix(found.summary), themes: themes(found.themes) }
    },
    synthesize: async (...args) =>
      (await provider.synthesize(...args)).map((s) => ({ ...s, statement: fix(s.statement), reasoning: fix(s.reasoning), suggested_action: fix(s.suggested_action), themes: themes(s.themes) })),
    // Its text sits in many fields, none of them an address
    scopeSignal: async (input) => JSON.parse(fix(JSON.stringify(await provider.scopeSignal(input)))),
    explainError: (input) => provider.explainError(input),
    // Names of publications, to be looked up as they are
    suggestSources: (input) => provider.suggestSources(input),
    findFeed: provider.findFeed && ((input) => provider.findFeed!(input)),
  }
}
