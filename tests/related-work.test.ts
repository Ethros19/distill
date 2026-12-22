import { describe, it, expect, vi, beforeEach } from 'vitest'
import { PgDialect } from 'drizzle-orm/pg-core'
import type { SQL } from 'drizzle-orm'
import type { LLMProvider } from '@/lib/llm/provider'
import { buildSynthesizeUserPrompt } from '@/lib/llm/synthesize-prompt'

const { execute } = vi.hoisted(() => ({ execute: vi.fn() }))
vi.mock('@/lib/db', () => ({ db: { execute } }))

import { matchRelatedWork, onePerTicket, parseMatches, workTitle } from '@/lib/related-work'

const signal = { statement: 'Exports are slow', reasoning: 'r', evidence: ['a'], suggested_action: 'Speed up exports', themes: ['exports'], strength: 1 }
const item = (id: string) => ({ id, title: id, summary: '' })

describe('work titles', () => {
  it('reads tickets, comments and plain text', () => {
    expect(workTitle('[ABC-12] Fix exports\n\nLong body')).toBe('ABC-12: Fix exports')
    expect(workTitle('[ABC-12] Comment:\n\nDone')).toBe('ABC-12 (comment)')
    expect(workTitle('Project update: Exports (health: onTrack)\n\nx')).toBe('Project update: Exports (health: onTrack)')
  })

  it('merges comments into their ticket and keeps the ranking', () => {
    const rows = [
      { id: '1', raw: '[ABC-1] Comment:\n\nx', summary: null },
      { id: '2', raw: '[ABC-2] Other', summary: null },
      { id: '3', raw: '[ABC-1] The ticket', summary: null },
    ]
    expect(onePerTicket(rows).map((r) => r.id)).toEqual(['3', '2'])
  })
})

describe('parseMatches', () => {
  it('keeps only items offered for that signal', () => {
    const text = 'Here: {"1": ["1.2", "2.1", "1.9", "1.2"], "2": "none"}'
    expect(parseMatches(text, [[item('a'), item('b')], [item('c')]])).toEqual([['b'], []])
  })
})

describe('matchRelatedWork', () => {
  const generateText = vi.fn()
  const provider = { generateText } as unknown as LLMProvider
  beforeEach(() => vi.clearAllMocks())

  it('looks only at work sources', async () => {
    execute.mockResolvedValue({ rows: [{ signal: 0, id: 'w', raw: '[ABC-1] Faster exports', summary: 's' }] })
    generateText.mockResolvedValueOnce('{"1": ["faster exports"]}').mockResolvedValueOnce('{"1": ["1.1"]}')
    expect(await matchRelatedWork([signal], provider)).toEqual([['w']])
    const { params } = new PgDialect().sqlToQuery(execute.mock.calls[0][0] as SQL)
    expect(params).toContain('linear')
    expect(params).not.toContain('granola')
  })

  it('does not ask for matches when no work is found', async () => {
    execute.mockResolvedValue({ rows: [] })
    generateText.mockResolvedValue('{"1": ["faster exports"]}')
    expect(await matchRelatedWork([signal], provider)).toEqual([[]])
    expect(generateText).toHaveBeenCalledOnce()
  })
})

describe('synthesis prompt', () => {
  it('puts conversations first, in full', () => {
    const base = { type: 'observation', themes: [], urgency: 1 }
    const prompt = buildSynthesizeUserPrompt([
      { ...base, id: 'e', source: 'email', summary: 'An email' },
      { ...base, id: 'c', source: 'granola', summary: 'Short', content: 'Full notes with pricing advice' },
    ])
    expect(prompt.indexOf('[c]')).toBeLessThan(prompt.indexOf('[e]'))
    expect(prompt).toContain('Full notes with pricing advice')
  })
})
