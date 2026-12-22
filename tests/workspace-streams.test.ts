import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const { getStreams, anthropicCreate, openaiCreate } = vi.hoisted(() => ({
  getStreams: vi.fn(),
  anthropicCreate: vi.fn(),
  openaiCreate: vi.fn(),
}))
vi.mock('@/lib/db', () => ({ db: {} }))
vi.mock('@/lib/stream-config', () => ({ getStreams }))
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    static RateLimitError = class extends Error {}
    messages = { create: anthropicCreate }
  },
}))
vi.mock('openai', () => ({
  default: class {
    static RateLimitError = class extends Error {}
    chat = { completions: { create: openaiCreate } }
  },
}))

import { structureInput } from '@/lib/structurer'
import { AnthropicProvider } from '@/lib/providers/anthropic'
import { OpenAIProvider } from '@/lib/providers/openai'
import { OllamaProvider } from '@/lib/providers/ollama'
import { parseProposals } from '@/lib/stream-proposals'
import { categoryToStream } from '@/lib/stream-utils'
import { streams as starters } from '../distill.config'

const farm = [
  { id: 'product', label: 'Customer Feedback', description: 'Feedback on our product', hex: '#000' },
  { id: 'crop-prices', label: 'Crop Prices', description: 'Grain and produce markets', hex: '#111', categories: ['Commodities'] },
]
const reply = (stream: string) =>
  JSON.stringify({ summary: 's', type: 'observation', themes: ['wheat'], urgency: 1, confidence: 1, is_feedback: false, stream })

const originalFetch = globalThis.fetch
const ollamaFetch = vi.fn()

const providers = {
  anthropic: {
    make: () => new AnthropicProvider('k'),
    answer: (t: string) => anthropicCreate.mockResolvedValue({ content: [{ type: 'text', text: t }] }),
    request: () => JSON.stringify(anthropicCreate.mock.calls[0]),
  },
  openai: {
    make: () => new OpenAIProvider('k'),
    answer: (t: string) => openaiCreate.mockResolvedValue({ choices: [{ message: { content: t } }] }),
    request: () => JSON.stringify(openaiCreate.mock.calls[0]),
  },
  ollama: {
    make: () => new OllamaProvider(),
    answer: (t: string) => ollamaFetch.mockResolvedValue({ ok: true, json: async () => ({ message: { content: t } }) }),
    request: () => JSON.stringify(ollamaFetch.mock.calls[0]),
  },
}

beforeEach(() => {
  vi.resetAllMocks()
  getStreams.mockResolvedValue(farm)
  globalThis.fetch = ollamaFetch as unknown as typeof fetch
})
afterEach(() => {
  globalThis.fetch = originalFetch
})

describe.each(Object.entries(providers))('saved streams with %s', (_name, p) => {
  it("sorts inputs into the workspace's own streams and mentions no others", async () => {
    p.answer(reply('crop-prices'))
    const result = await structureInput('Wheat is up 4%', 'rss', 'Feed', p.make())
    expect(result.stream).toBe('crop-prices')
    expect(p.request()).toContain('Grain and produce markets')
    expect(p.request()).not.toMatch(/event-|budget|competitors/i)
  })

  it('drops a stream the workspace does not have', async () => {
    p.answer(reply('event-tech'))
    expect((await structureInput('x', 'rss', 'Feed', p.make())).stream).toBeNull()
  })
})

describe('parseProposals', () => {
  it('keeps the feedback stream first and builds valid streams', () => {
    const streams = parseProposals(
      'Here you go:\n```json\n' +
        JSON.stringify([
          { label: 'Crop & Grain Prices', description: 'Markets', categories: ['Commodities'] },
          { label: 'Farm Policy', description: 'Subsidies', categories: ['commodities', 'Policy'], high_volume: true },
          { label: 'Farm Policy', description: 'repeat' },
          { label: '', description: 'no label' },
        ]) +
        '\n```',
    )
    expect(streams.map((s) => s.id)).toEqual(['product', 'crop-and-grain-prices', 'farm-policy'])
    expect(streams[1].pinFirst).toBe(true)
    expect(streams[2]).toMatchObject({ highVolume: true, categories: ['Policy'] })
  })

  it('returns nothing for an unusable reply', () => {
    expect(parseProposals('Sorry, I cannot help')).toEqual([])
    expect(parseProposals('[{"label": ')).toEqual([])
  })
})

describe('starter streams', () => {
  it('are not about one industry', () => {
    expect(JSON.stringify(starters)).not.toMatch(/event|budget|piper/i)
  })
  it('map feed categories to streams', () => {
    expect(categoryToStream(farm, 'Commodities')).toBe('crop-prices')
    expect(categoryToStream(farm, 'Unknown')).toBeNull()
  })
})
