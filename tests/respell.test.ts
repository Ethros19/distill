import { expect, it, vi } from 'vitest'
import type { LLMProvider } from '@/lib/llm/provider'
import { isRespelling, respell, withSpelling } from '@/lib/respell'

const swaps = [{ use: 'ProCim', not: 'Prosim' }]

it.each([
  ['Replacing ProSim, not Prosim.', 'Replacing ProCim, not ProCim.'],
  ["ProSim's exports and a ProSim-based budget", "ProCim's exports and a ProCim-based budget"],
  ['PROSIM', 'PROCIM'],
  ['{"themes":["prosim_replacement","replace_prosim"]}', '{"themes":["procim_replacement","replace_procim"]}'],
  ['{"url":"https://x.example/ProSim","t":"ProSim"}', '{"url":"https://x.example/ProSim","t":"ProCim"}'],
  ['jo@ProSim.example or ProSim.com', 'jo@ProSim.example or ProSim.com'],
  ['It runs on ProSim. Next', 'It runs on ProCim. Next'],
  ['ProSimulator', 'ProSimulator'],
])('respells %s', (text, fixed) => expect(respell(text, swaps)).toBe(fixed))

it('leaves an ordinary word that looks like a name', () => {
  expect(respell('We tailor it for Tailor', [{ use: 'Taylor', not: 'Tailor' }])).toBe('We tailor it for Taylor')
})

it('tells a respelled name from another word', () => {
  expect(isRespelling({ use: 'GitHub', not: 'Git Hub' })).toBe(true)
  expect(isRespelling({ use: 'ProCim', not: 'ProSAM' })).toBe(true)
  expect(isRespelling({ use: 'delegates', not: 'attendees' })).toBe(false)
  expect(isRespelling({ use: 'Acme Distill', not: 'Distill' })).toBe(false)
  expect(isRespelling({ use: 'color', not: 'colour' })).toBe(false)
})

it('fixes signals and summaries, and never the ids they rest on', async () => {
  const provider = {
    synthesize: async () => [{ statement: 'ProSim', reasoning: 'ProSim', evidence: ['Prosim'], suggested_action: 'ProSim', themes: ['prosim', 'procim'], strength: 1 }],
    structure: async () => ({ summary: 'On ProSim', themes: ['prosim_export'] }),
    generateText: vi.fn(),
  } as unknown as LLMProvider
  const fixed = withSpelling(provider, { spelling: 'any', swaps })
  expect(await fixed.synthesize([])).toEqual([{ statement: 'ProCim', reasoning: 'ProCim', evidence: ['Prosim'], suggested_action: 'ProCim', themes: ['procim'], strength: 1 }])
  expect(await fixed.structure({} as never)).toMatchObject({ summary: 'On ProCim', themes: ['procim_export'] })
  expect(withSpelling(provider, { spelling: 'any', swaps: [{ use: 'delegates', not: 'attendees' }] })).toBe(provider)
})
