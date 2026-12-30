import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LLMProvider } from '@/lib/llm/provider'

vi.mock('@/lib/stream-config', () => ({ getStreams: async () => [{ id: 'industry', label: 'Industry', description: '', hex: '#000000' }] }))
import { structureInput } from '@/lib/structurer'

const generateText = vi.fn()
const structure = vi.fn()
const provider = { generateText, structure } as unknown as LLMProvider
const answer = { summary: 's', type: 'observation', themes: [], urgency: 1, confidence: 1, is_feedback: false, stream: 'industry' }
const sort = (source = 'email') => structureInput('Buy our attendee list', source, 'Stranger <a@b.test>', provider)

beforeEach(() => {
  generateText.mockReset().mockResolvedValue('PRIVATE')
  structure.mockReset().mockResolvedValue(answer)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('mail sent to the company', () => {
  it('is marked as a message and kept out of the streams', async () => {
    expect(await sort()).toMatchObject({ type: 'message', stream: null, summary: 's' })
  })

  it('counts as news when it was published, or when nobody can say', async () => {
    generateText.mockResolvedValueOnce('PUBLISHED').mockResolvedValueOnce('Hard to say. Not PRIVATE?').mockRejectedValueOnce(new Error('overloaded'))
    for (let i = 0; i < 3; i++) expect(await sort()).toMatchObject({ type: 'observation', stream: 'industry' })
  })

  it('counts like feedback when it is from a possible customer', async () => {
    generateText.mockResolvedValue('ENQUIRY')
    expect(await sort()).toMatchObject({ type: 'observation', is_feedback: true })
  })

  it('is never asked about feedback, or about anything but email', async () => {
    await sort('rss')
    structure.mockResolvedValue({ ...answer, is_feedback: true })
    expect(await sort()).toMatchObject({ type: 'observation', is_feedback: true })
    expect(generateText).not.toHaveBeenCalled()
  })
})

describe('a page from the web', () => {
  it('is news, even when it reads like an opinion about a product', async () => {
    structure.mockResolvedValue({ ...answer, is_feedback: true })
    expect(await sort('url')).toMatchObject({ is_feedback: false })
    expect(await sort('support')).toMatchObject({ is_feedback: true })
  })
})
