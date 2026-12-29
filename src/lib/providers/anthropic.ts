import Anthropic from '@anthropic-ai/sdk'
import { EXPLAIN_SYSTEM_PROMPT, buildExplainUserPrompt, type ExplainErrorInput } from '../llm/explain-prompt'
import { FIND_FEED_SYSTEM_PROMPT, buildFindFeedPrompt, parseFoundFeeds, type FindFeedInput } from '../llm/find-feed-prompt'
import { SUGGEST_SYSTEM_PROMPT, buildSuggestUserPrompt, parseSuggestions, type SourceSuggestion, type SuggestSourcesInput } from '../llm/suggest-prompt'
import type { GenerateTextInput, LLMProvider } from '../llm/provider'
import type { RawInput, StructuredInput, SynthesisInput, LLMSignal, PriorSignal, AgentSpec, ScopeSignalInput } from '../llm/types'
import { StructuredInputSchema, SynthesisResultSchema } from '../llm/types'
import { buildStructureSystemPrompt } from '../llm/structure-prompt'
import { SYNTHESIZE_SYSTEM_PROMPT, buildSynthesizeUserPrompt } from '../llm/synthesize-prompt'
import { DEFAULT_SYNTHESIZE_MODEL } from '../llm/synthesize-models'
import { LLMError, LLMRateLimitError, LLMOverloadedError, type LLMOperation } from '../llm/errors'
import { SCOPE_SYSTEM_PROMPT, buildScopeUserPrompt, finalizeAgentSpec } from '../llm/agent-brief-prompt'

const STRUCTURE_MODEL = process.env.ANTHROPIC_STRUCTURE_MODEL || 'claude-haiku-5-5'
/** Drafting and matching, where quality matters but the work is routine */
const SCOPE_MODEL = process.env.ANTHROPIC_SCOPE_MODEL || 'claude-sonnet-5-6'

/** Models that take a server-side fallback when a safety check declines a request */
const FALLBACK_BETA = 'server-side-fallback-2026-07-01'
const canFallBack = (model: string) => /^claude-(fable|opus)-5/.test(model)

// Claude 5.x models think adaptively by default, and thinking counts toward
// max_tokens, so limits leave room for it on top of the expected text.

const MAX_SEARCH_TURNS = 4

function stripCodeBlock(text: string): string {
  const match = text.match(/```(?:json)?\s*\n?([\s\S]*?)\n?\s*```/)
  return match ? match[1].trim() : text.trim()
}

export class AnthropicProvider implements LLMProvider {
  private client: Anthropic

  private synthesizeModel: string

  constructor(apiKey: string, options: { synthesizeModel?: string } = {}) {
    this.client = new Anthropic({ apiKey })
    this.synthesizeModel = options.synthesizeModel || process.env.ANTHROPIC_SYNTHESIZE_MODEL || DEFAULT_SYNTHESIZE_MODEL
  }

  /** The strongest model, with room to think. Streamed because it can take minutes. */
  private async thinkHard(system: string, prompt: string, operation: LLMOperation): Promise<string> {
    const response = await this.client.beta.messages
      .stream({
        model: this.synthesizeModel,
        max_tokens: 40000,
        output_config: { effort: 'high' },
        system,
        messages: [{ role: 'user', content: prompt }],
        ...(canFallBack(this.synthesizeModel)
          ? { betas: [FALLBACK_BETA], fallbacks: [{ model: 'claude-opus-4-8' }] }
          : {}),
      })
      .finalMessage()

    if (response.stop_reason === 'refusal') {
      throw new LLMError('The AI model declined to read this week\u2019s inputs. Pick another model under Integrations and run it again.', 'anthropic', operation)
    }
    if (response.stop_reason === 'max_tokens') {
      throw new LLMError('The AI model ran out of room before finishing. Run it again.', 'anthropic', operation)
    }
    const text = response.content.map((block) => (block.type === 'text' ? block.text : '')).join('')
    if (!text) throw new LLMError('No text response from Anthropic', 'anthropic', operation)
    return text.trim()
  }

  async structure(input: RawInput): Promise<StructuredInput> {
    try {
      const response = await this.client.messages.create({
        model: STRUCTURE_MODEL,
        max_tokens: 4096,
        output_config: { effort: 'low' },
        system: buildStructureSystemPrompt(input.streams),
        messages: [
          {
            role: 'user',
            content: `Source: ${input.source}\nContributor: ${input.contributor}\n\nFeedback:\n${input.content}`,
          },
        ],
      })

      const textBlock = response.content.find((block) => block.type === 'text')
      if (!textBlock || textBlock.type !== 'text') {
        throw new LLMError('No text response from Anthropic', 'anthropic', 'structure')
      }

      const parsed = JSON.parse(stripCodeBlock(textBlock.text))
      return StructuredInputSchema.parse(parsed)
    } catch (error) {
      if (error instanceof LLMError) throw error
      if (error instanceof Anthropic.RateLimitError) {
        throw new LLMRateLimitError('anthropic', 'structure')
      }
      if (error instanceof Anthropic.APIError && error.status === 529) {
        throw new LLMOverloadedError('anthropic', 'structure')
      }
      throw new LLMError(
        error instanceof Error ? error.message : 'Unknown error during structuring',
        'anthropic',
        'structure',
        error,
      )
    }
  }

  async synthesize(inputs: SynthesisInput[], priorSignals?: PriorSignal[], productContext?: string): Promise<LLMSignal[]> {
    try {
      const userContent = buildSynthesizeUserPrompt(inputs, priorSignals, productContext)

      const parsed = JSON.parse(stripCodeBlock(await this.thinkHard(SYNTHESIZE_SYSTEM_PROMPT, userContent, 'synthesize')))
      const result = SynthesisResultSchema.parse(parsed)
      return result.signals
    } catch (error) {
      if (error instanceof LLMError) throw error
      if (error instanceof Anthropic.RateLimitError) {
        throw new LLMRateLimitError('anthropic', 'synthesize')
      }
      if (error instanceof Anthropic.APIError && error.status === 529) {
        throw new LLMOverloadedError('anthropic', 'synthesize')
      }
      throw new LLMError(
        error instanceof Error ? error.message : 'Unknown error during synthesis',
        'anthropic',
        'synthesize',
        error,
      )
    }
  }

  async scopeSignal(input: ScopeSignalInput): Promise<AgentSpec> {
    try {
      const response = await this.client.messages.create({
        model: SCOPE_MODEL,
        max_tokens: 16000,
        system: SCOPE_SYSTEM_PROMPT,
        messages: [{ role: 'user', content: buildScopeUserPrompt(input) }],
      })

      const textBlock = response.content.find((block) => block.type === 'text')
      if (!textBlock || textBlock.type !== 'text') {
        throw new LLMError('No text response from Anthropic', 'anthropic', 'scopeSignal')
      }

      return finalizeAgentSpec(JSON.parse(stripCodeBlock(textBlock.text)), input)
    } catch (error) {
      if (error instanceof LLMError) throw error
      if (error instanceof Anthropic.RateLimitError) {
        throw new LLMRateLimitError('anthropic', 'scopeSignal')
      }
      if (error instanceof Anthropic.APIError && error.status === 529) {
        throw new LLMOverloadedError('anthropic', 'scopeSignal')
      }
      throw new LLMError(
        error instanceof Error ? error.message : 'Unknown error while drafting the agent brief',
        'anthropic',
        'scopeSignal',
        error,
      )
    }
  }

  async generateText(input: GenerateTextInput): Promise<string> {
    try {
      if (input.quality === 'deep') return await this.thinkHard(input.system, input.prompt, 'generateText')
      const response = await this.client.messages.create({
        model: input.quality === 'best' ? SCOPE_MODEL : STRUCTURE_MODEL,
        max_tokens: 8000,
        output_config: { effort: 'low' },
        system: input.system,
        messages: [{ role: 'user', content: input.prompt }],
      })
      const text = response.content.map((block) => (block.type === 'text' ? block.text : '')).join('')
      if (!text) throw new LLMError('No text response from Anthropic', 'anthropic', 'generateText')
      return text.trim()
    } catch (error) {
      if (error instanceof LLMError) throw error
      throw new LLMError(
        error instanceof Error ? error.message : 'Unknown error generating text',
        'anthropic',
        'generateText',
        error,
      )
    }
  }

  async explainError(input: ExplainErrorInput): Promise<string> {
    try {
      const response = await this.client.messages.create({
        model: STRUCTURE_MODEL,
        max_tokens: 2048,
        output_config: { effort: 'low' },
        system: EXPLAIN_SYSTEM_PROMPT,
        messages: [{ role: 'user', content: buildExplainUserPrompt(input) }],
      })
      const textBlock = response.content.find((block) => block.type === 'text')
      if (!textBlock || textBlock.type !== 'text') {
        throw new LLMError('No text response from Anthropic', 'anthropic', 'explainError')
      }
      return textBlock.text.trim()
    } catch (error) {
      if (error instanceof LLMError) throw error
      throw new LLMError(
        error instanceof Error ? error.message : 'Unknown error explaining error',
        'anthropic',
        'explainError',
        error,
      )
    }
  }

  /** Searches the web, so suggestions reflect what is publishing now */
  async suggestSources(input: SuggestSourcesInput): Promise<SourceSuggestion[]> {
    return parseSuggestions(await this.searchWeb(SUGGEST_SYSTEM_PROMPT, buildSuggestUserPrompt(input), 'suggestSources'))
  }

  async findFeed(input: FindFeedInput): Promise<string[]> {
    return parseFoundFeeds(await this.searchWeb(FIND_FEED_SYSTEM_PROMPT, buildFindFeedPrompt(input), 'findFeed', 10))
  }

  private async searchWeb(system: string, prompt: string, operation: 'suggestSources' | 'findFeed', maxSearches = 6): Promise<string> {
    try {
      const messages: Anthropic.MessageParam[] = [{ role: 'user', content: prompt }]
      let text = ''
      let container: string | undefined
      for (let turn = 0; turn < MAX_SEARCH_TURNS; turn++) {
        const response = await this.client.messages
          .stream({
            model: SCOPE_MODEL,
            max_tokens: 16000,
            output_config: { effort: 'low' },
            system,
            tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: maxSearches }],
            messages,
            ...(container ? { container } : {}),
          })
          .finalMessage()
        text += response.content.map((block) => (block.type === 'text' ? block.text : '')).join('')
        if (response.stop_reason !== 'pause_turn') return text
        // A long search pauses: send the turn back unchanged to continue it
        messages.push({ role: 'assistant', content: response.content })
        container = response.container?.id ?? container
      }
      throw new LLMError('The search took too long', 'anthropic', operation)
    } catch (error) {
      if (error instanceof LLMError) throw error
      throw new LLMError(error instanceof Error ? error.message : 'Unknown error searching the web', 'anthropic', operation, error)
    }
  }
}
