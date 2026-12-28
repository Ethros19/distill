import { AnthropicProvider } from '../providers/anthropic'
import { OpenAIProvider } from '../providers/openai'
import { OllamaProvider } from '../providers/ollama'
import { MockProvider } from '../providers/mock'
import type { LLMProvider } from './provider'
import { db } from '../db'
import { settings } from '../schema'
import { eq } from 'drizzle-orm'
import { getSecretSetting } from '../secrets'
import { withSpelling } from '../respell'
import { getWording } from '../wording-settings'

/**
 * Synchronous provider factory using only env vars.
 * Used in contexts where async DB reads aren't practical.
 */
export function getLLMProvider(): LLMProvider {
  const providerName = process.env.LLM_PROVIDER || 'anthropic'

  switch (providerName) {
    case 'anthropic':
      return new AnthropicProvider(process.env.ANTHROPIC_API_KEY!)
    case 'openai':
      return new OpenAIProvider(process.env.OPENAI_API_KEY!)
    case 'ollama':
      return new OllamaProvider()
    case 'mock':
      return new MockProvider()
    default:
      throw new Error(
        `Unknown LLM provider: ${providerName}. Supported: anthropic, openai, ollama, mock`,
      )
  }
}

/**
 * Async provider factory that checks DB-stored keys first, then env vars.
 * Prefer this in route handlers and server components. Names set under
 * Preferred words are spelled that way in everything it writes.
 */
export async function getLLMProviderAsync(): Promise<LLMProvider> {
  const provider = await configuredProvider()
  return withSpelling(provider, await getWording())
}

async function configuredProvider(): Promise<LLMProvider> {
  const rows = await db
    .select()
    .from(settings)
    .where(eq(settings.key, 'llm_provider'))
    .then((r) => r[0])

  const dbProvider = rows?.value
  const providerName = dbProvider || process.env.LLM_PROVIDER || 'anthropic'

  switch (providerName) {
    case 'anthropic': {
      const apiKey = (await getSecretSetting('api_key_anthropic')) || process.env.ANTHROPIC_API_KEY
      if (!apiKey) throw new Error('Anthropic API key not configured. Set it in Integrations or as ANTHROPIC_API_KEY env var.')
      const modelRow = await db
        .select()
        .from(settings)
        .where(eq(settings.key, 'synthesize_model'))
        .then((r) => r[0])
      return new AnthropicProvider(apiKey, { synthesizeModel: modelRow?.value })
    }
    case 'openai': {
      const apiKey = (await getSecretSetting('api_key_openai')) || process.env.OPENAI_API_KEY
      if (!apiKey) throw new Error('OpenAI API key not configured. Set it in Integrations or as OPENAI_API_KEY env var.')
      return new OpenAIProvider(apiKey)
    }
    case 'ollama': {
      const urlRow = await db
        .select()
        .from(settings)
        .where(eq(settings.key, 'ollama_base_url'))
        .then((r) => r[0])
      if (urlRow?.value) {
        process.env.OLLAMA_BASE_URL = urlRow.value
      }
      return new OllamaProvider()
    }
    case 'mock':
      return new MockProvider()
    default:
      throw new Error(
        `Unknown LLM provider: ${providerName}. Supported: anthropic, openai, ollama, mock`,
      )
  }
}
