import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { getLLMProvider, getLLMProviderAsync } from '../src/lib/llm/provider-factory'
import { AnthropicProvider } from '../src/lib/providers/anthropic'
import { OpenAIProvider } from '../src/lib/providers/openai'
import { OllamaProvider } from '../src/lib/providers/ollama'
import { MockProvider } from '../src/lib/providers/mock'

// The factory reads settings from the database; keep tests off a real connection.
// Each `where` returns the stored setting rows queued for that lookup (default: none).
const { mockSettingRows, mockGetSecretSetting } = vi.hoisted(() => ({
  mockSettingRows: vi.fn((): Array<{ key: string; value: string }> => []),
  mockGetSecretSetting: vi.fn(async (): Promise<string | null> => null),
}))

vi.mock('../src/lib/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => Promise.resolve(mockSettingRows()),
      }),
    }),
  },
}))

vi.mock('../src/lib/secrets', () => ({
  getSecretSetting: mockGetSecretSetting,
}))

// Mock SDK modules with proper class constructors
vi.mock('@anthropic-ai/sdk', () => {
  return {
    default: class MockAnthropic {
      constructor() {}
    },
  }
})
vi.mock('openai', () => {
  return {
    default: class MockOpenAI {
      constructor() {}
    },
  }
})

describe('getLLMProvider', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('returns AnthropicProvider when LLM_PROVIDER is "anthropic"', () => {
    vi.stubEnv('LLM_PROVIDER', 'anthropic')
    vi.stubEnv('ANTHROPIC_API_KEY', 'test-key')
    const provider = getLLMProvider()
    expect(provider).toBeInstanceOf(AnthropicProvider)
  })

  it('returns AnthropicProvider when LLM_PROVIDER is not set (default)', () => {
    vi.stubEnv('LLM_PROVIDER', '')
    delete process.env.LLM_PROVIDER
    vi.stubEnv('ANTHROPIC_API_KEY', 'test-key')
    const provider = getLLMProvider()
    expect(provider).toBeInstanceOf(AnthropicProvider)
  })

  it('returns OpenAIProvider when LLM_PROVIDER is "openai"', () => {
    vi.stubEnv('LLM_PROVIDER', 'openai')
    vi.stubEnv('OPENAI_API_KEY', 'test-key')
    const provider = getLLMProvider()
    expect(provider).toBeInstanceOf(OpenAIProvider)
  })

  it('returns OllamaProvider when LLM_PROVIDER is "ollama"', () => {
    vi.stubEnv('LLM_PROVIDER', 'ollama')
    const provider = getLLMProvider()
    expect(provider).toBeInstanceOf(OllamaProvider)
  })

  it('returns MockProvider when LLM_PROVIDER is "mock"', () => {
    vi.stubEnv('LLM_PROVIDER', 'mock')
    const provider = getLLMProvider()
    expect(provider).toBeInstanceOf(MockProvider)
  })

  it('throws Error with descriptive message for unknown provider', () => {
    vi.stubEnv('LLM_PROVIDER', 'invalid-provider')
    expect(() => getLLMProvider()).toThrow(
      'Unknown LLM provider: invalid-provider. Supported: anthropic, openai, ollama, mock',
    )
  })
})

describe('getLLMProviderAsync', () => {
  beforeEach(() => {
    mockSettingRows.mockReset()
    mockSettingRows.mockReturnValue([])
    mockGetSecretSetting.mockReset()
    mockGetSecretSetting.mockResolvedValue(null)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('uses the provider stored in settings over LLM_PROVIDER', async () => {
    vi.stubEnv('LLM_PROVIDER', 'anthropic')
    mockSettingRows.mockReturnValueOnce([{ key: 'llm_provider', value: 'mock' }])

    const provider = await getLLMProviderAsync()
    expect(provider).toBeInstanceOf(MockProvider)
  })

  it('falls back to LLM_PROVIDER when no provider is stored', async () => {
    vi.stubEnv('LLM_PROVIDER', 'ollama')

    const provider = await getLLMProviderAsync()
    expect(provider).toBeInstanceOf(OllamaProvider)
  })

  it('prefers the stored Anthropic key over ANTHROPIC_API_KEY', async () => {
    vi.stubEnv('LLM_PROVIDER', 'anthropic')
    vi.stubEnv('ANTHROPIC_API_KEY', '')
    mockGetSecretSetting.mockResolvedValueOnce('stored-key')

    const provider = await getLLMProviderAsync()
    expect(provider).toBeInstanceOf(AnthropicProvider)
    expect(mockGetSecretSetting).toHaveBeenCalledWith('api_key_anthropic')
  })

  it('throws a clear error when no Anthropic key is configured anywhere', async () => {
    vi.stubEnv('LLM_PROVIDER', 'anthropic')
    vi.stubEnv('ANTHROPIC_API_KEY', '')

    await expect(getLLMProviderAsync()).rejects.toThrow('Anthropic API key not configured')
  })

  it('spells names the way that was set, in what it writes', async () => {
    mockSettingRows.mockReturnValueOnce([{ key: 'llm_provider', value: 'mock' }]).mockReturnValueOnce([{ key: 'preferred_wording', value: '{"swaps":[{"use":"ProCim","not":"Prosim"}]}' }])
    const generateText = vi.spyOn(MockProvider.prototype, 'generateText').mockResolvedValue('Replacing ProSim')
    const provider = await getLLMProviderAsync()
    expect(await provider.generateText({ system: '', prompt: '', quality: 'fast' })).toBe('Replacing ProCim')
    generateText.mockRestore()
  })

  it('throws for an unknown stored provider', async () => {
    mockSettingRows.mockReturnValueOnce([{ key: 'llm_provider', value: 'unknown-provider' }])

    await expect(getLLMProviderAsync()).rejects.toThrow('Unknown LLM provider: unknown-provider')
  })
})
