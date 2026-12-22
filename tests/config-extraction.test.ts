import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// ---------------------------------------------------------------------------
// Mocks — vi.hoisted ensures these are available before vi.mock hoisting
// ---------------------------------------------------------------------------

const { mockMessagesCreate, mockEmailsSend, mockPut } = vi.hoisted(() => ({
  mockMessagesCreate: vi.fn(),
  mockEmailsSend: vi.fn(),
  mockPut: vi.fn(),
}))

vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    messages = { create: mockMessagesCreate }
    beta = { messages: { stream: (body: unknown) => ({ finalMessage: () => mockMessagesCreate(body) }) } }
    static RateLimitError = class extends Error {}
    static APIError = class extends Error {}
  },
}))

vi.mock('resend', () => ({
  Resend: class {
    emails = { send: mockEmailsSend }
  },
}))

vi.mock('@vercel/blob', () => ({
  put: mockPut,
}))

// ---------------------------------------------------------------------------
// Anthropic Provider — model env var tests
// ---------------------------------------------------------------------------

const streams = [
  { id: 'product', label: 'Customer Feedback', description: 'Direct feedback', hex: '#000' },
  { id: 'crop-prices', label: 'Crop Prices', description: 'Grain and produce markets', hex: '#111' },
]

describe('Anthropic provider model configuration', () => {
  const originalStructureModel = process.env.ANTHROPIC_STRUCTURE_MODEL
  const originalSynthesizeModel = process.env.ANTHROPIC_SYNTHESIZE_MODEL

  beforeEach(() => {
    vi.clearAllMocks()
    mockMessagesCreate.mockResolvedValue({
      content: [{ type: 'text', text: '{"summary":"test","type":"observation","themes":["test"],"urgency":1,"confidence":0.9,"is_feedback":true}' }],
    })
  })

  afterEach(() => {
    if (originalStructureModel === undefined) {
      delete process.env.ANTHROPIC_STRUCTURE_MODEL
    } else {
      process.env.ANTHROPIC_STRUCTURE_MODEL = originalStructureModel
    }
    if (originalSynthesizeModel === undefined) {
      delete process.env.ANTHROPIC_SYNTHESIZE_MODEL
    } else {
      process.env.ANTHROPIC_SYNTHESIZE_MODEL = originalSynthesizeModel
    }
    vi.resetModules()
  })

  it('uses default structure model when ANTHROPIC_STRUCTURE_MODEL is not set', async () => {
    delete process.env.ANTHROPIC_STRUCTURE_MODEL

    const { AnthropicProvider } = await import('@/lib/providers/anthropic')
    const provider = new AnthropicProvider('test-key')

    await provider.structure({ streams, content: 'test feedback', source: 'email', contributor: 'user@test.com' })

    expect(mockMessagesCreate).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'claude-haiku-5-5' }),
    )
  })

  it('uses custom structure model from ANTHROPIC_STRUCTURE_MODEL env var', async () => {
    process.env.ANTHROPIC_STRUCTURE_MODEL = 'claude-haiku-custom'

    const { AnthropicProvider } = await import('@/lib/providers/anthropic')
    const provider = new AnthropicProvider('test-key')

    await provider.structure({ streams, content: 'test feedback', source: 'email', contributor: 'user@test.com' })

    expect(mockMessagesCreate).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'claude-haiku-custom' }),
    )
  })

  it('uses default synthesize model when ANTHROPIC_SYNTHESIZE_MODEL is not set', async () => {
    delete process.env.ANTHROPIC_SYNTHESIZE_MODEL
    mockMessagesCreate.mockResolvedValue({
      content: [{ type: 'text', text: '{"signals":[]}' }],
    })

    const { AnthropicProvider } = await import('@/lib/providers/anthropic')
    const provider = new AnthropicProvider('test-key')

    await provider.synthesize([
      { id: '1', summary: 'test', type: 'observation', themes: ['test'], urgency: 1, source: 'email' },
      { id: '2', summary: 'test2', type: 'bug_report', themes: ['bug'], urgency: 3, source: 'paste' },
    ])

    expect(mockMessagesCreate).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'claude-opus-5-6', fallbacks: [{ model: 'claude-opus-4-8' }] }),
    )
  })

  it('uses the model chosen in the app over the env var', async () => {
    process.env.ANTHROPIC_SYNTHESIZE_MODEL = 'claude-sonnet-custom'
    mockMessagesCreate.mockResolvedValue({ content: [{ type: 'text', text: '{"signals":[]}' }] })
    const { AnthropicProvider } = await import('@/lib/providers/anthropic')
    await new AnthropicProvider('test-key', { synthesizeModel: 'claude-fable-5-2' }).synthesize([])
    expect(mockMessagesCreate).toHaveBeenCalledWith(expect.objectContaining({ model: 'claude-fable-5-2' }))
  })

  it.each([['refusal', 'declined'], ['max_tokens', 'ran out of room']])('explains a %s stop', async (stop_reason, words) => {
    mockMessagesCreate.mockResolvedValue({ stop_reason, content: [] })
    const { AnthropicProvider } = await import('@/lib/providers/anthropic')
    await expect(new AnthropicProvider('test-key').synthesize([])).rejects.toThrow(words)
  })

  it('uses custom synthesize model from ANTHROPIC_SYNTHESIZE_MODEL env var', async () => {
    process.env.ANTHROPIC_SYNTHESIZE_MODEL = 'claude-sonnet-custom'
    mockMessagesCreate.mockResolvedValue({
      content: [{ type: 'text', text: '{"signals":[]}' }],
    })

    const { AnthropicProvider } = await import('@/lib/providers/anthropic')
    const provider = new AnthropicProvider('test-key')

    await provider.synthesize([
      { id: '1', summary: 'test', type: 'observation', themes: ['test'], urgency: 1, source: 'email' },
      { id: '2', summary: 'test2', type: 'bug_report', themes: ['bug'], urgency: 3, source: 'paste' },
    ])

    expect(mockMessagesCreate).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'claude-sonnet-custom' }),
    )
  })
})
