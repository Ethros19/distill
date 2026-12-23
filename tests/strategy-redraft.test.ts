import { expect, it, vi } from 'vitest'

const { generateText } = vi.hoisted(() => ({ generateText: vi.fn() }))
vi.mock('@/lib/company-config', () => ({ getWorkspaceProfile: async () => ({ companyName: 'Acme', productContext: 'Secret roadmap' }) }))
vi.mock('@/lib/llm/provider-factory', () => ({ getLLMProviderAsync: async () => ({ generateText }) }))
vi.mock('@/lib/wording-settings', () => ({ getWordingRules: async () => '\nBritish' }))

import { parseRedraft, redraftStrategy } from '@/lib/strategy-redraft'

it('starts with why, and leaves out what the notes never said', () => {
  const answer = 'Here it is:\n{"what":"We make ovens.","why":"Bread matters.","voice":["Be warm"," "],"avoid":[],"questions":["a","b","c","d"]}'
  expect(parseRedraft(answer)).toEqual({ strategy: '## Why we exist\n\nBread matters.\n\n## What we do\n\nWe make ovens.\n\n## How we sound\n\n- Be warm', questions: ['a', 'b', 'c'] })
})

it('refuses an empty or broken answer, so the text box is never wiped', () => {
  for (const bad of ['', 'Sorry', '{}', '{"questions":["Who are you?"]}']) expect(() => parseRedraft(bad)).toThrow()
})

it('works from the notes and the company name, not from internal product plans', async () => {
  generateText.mockResolvedValue('{"why":"Bread matters."}')
  await redraftStrategy('we like bread')
  const { system, prompt } = generateText.mock.calls[0][0]
  expect(prompt).toContain('we like bread')
  expect(prompt).toContain('Acme')
  expect(system + prompt).not.toContain('Secret roadmap')
  expect(system).toContain('British')
})
