import Anthropic from '@anthropic-ai/sdk'
import { EXPLAIN_SYSTEM_PROMPT, buildExplainUserPrompt, type ExplainErrorInput } from '../llm/explain-prompt'
import { SUGGEST_SYSTEM_PROMPT, buildSuggestUserPrompt, parseSuggestions, type SourceSuggestion, type SuggestSourcesInput } from '../llm/suggest-prompt'
import type { GenerateTextInput, LLMProvider } from '../llm/provider'
import type { RawInput, StructuredInput, SynthesisInput, LLMSignal, PriorSignal, AgentSpec, ScopeSignalInput } from '../llm/types'
import { StructuredInputSchema, SynthesisResultSchema } from '../llm/types'
import { buildStructureSystemPrompt } from '../llm/structure-prompt'
import { SYNTHESIZE_SYSTEM_PROMPT, buildSynthesizeUserPrompt } from '../llm/synthesize-prompt'
import { DEFAULT_SYNTHESIZE_MODEL } from '../llm/synthesize-models'
import { LLMError, LLMRateLimitError, LLMOverloadedError } from '../llm/errors'
import { SCOPE_SYSTEM_PROMPT, buildScopeUserPrompt, finalizeAgentSpec } from '../llm/agent-brief-prompt'

const STRUCTURE_MODEL = process.env.ANTHROPIC_STRUCTURE_MODEL || 'claude-haiku-5-5'
const NARRATIVE_MODEL = process.env.ANTHROPIC_NARRATIVE_MODEL || 'claude-opus-5-6'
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

  async synthesize(inputs: SynthesisInput[], priorSignals?: PriorSignal[], productContext?: string, industryInputs?: SynthesisInput[]): Promise<LLMSignal[]> {
    try {
      const userContent = buildSynthesizeUserPrompt(inputs, priorSignals, productContext, industryInputs)

      // Streamed because the strongest models can take minutes
      const response = await this.client.beta.messages
        .stream({
          model: this.synthesizeModel,
          max_tokens: 40000,
          output_config: { effort: 'high' },
          system: SYNTHESIZE_SYSTEM_PROMPT,
          messages: [{ role: 'user', content: userContent }],
          ...(canFallBack(this.synthesizeModel)
            ? { betas: [FALLBACK_BETA], fallbacks: [{ model: 'claude-opus-4-8' }] }
            : {}),
        })
        .finalMessage()

      if (response.stop_reason === 'refusal') {
        throw new LLMError('The AI model declined to read this week\u2019s inputs. Pick another model under Integrations and run it again.', 'anthropic', 'synthesize')
      }
      if (response.stop_reason === 'max_tokens') {
        throw new LLMError('The AI model ran out of room before finishing the signals. Run it again.', 'anthropic', 'synthesize')
      }

      const textBlock = response.content.find((block) => block.type === 'text')
      if (!textBlock || textBlock.type !== 'text') {
        throw new LLMError('No text response from Anthropic', 'anthropic', 'synthesize')
      }

      const parsed = JSON.parse(stripCodeBlock(textBlock.text))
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

  async generateNarrative(signals: LLMSignal[], industryContext: SynthesisInput[], productContext?: string): Promise<string> {
    try {
      const signalSummary = signals
        .map((s) => `- **${s.statement}** (strength: ${s.strength}, themes: ${s.themes.join(', ')})\n  Reasoning: ${s.reasoning}`)
        .join('\n')

      const industrySummary = industryContext
        .map((i) => `- [${i.stream}] (urgency: ${i.urgency}) ${i.summary} | themes: ${i.themes.join(', ')}`)
        .join('\n')

      let userContent = `Generate a synthesis narrative based on these signals and industry context.\n\nSIGNALS GENERATED:\n${signalSummary}\n\nINDUSTRY CONTEXT:\n${industrySummary}`

      if (productContext) {
        userContent += `\n\nPRODUCT CONTEXT:\n${productContext}`
      }

      const response = await this.client.messages.create({
        model: NARRATIVE_MODEL,
        max_tokens: 16000,
        system: `You are a business intelligence narrator for a product leader. Your job is to surface what the team DOESN'T already know — market shifts, competitive moves, customer behavior changes, and industry trends.

CRITICAL FRAMING RULE: Internal engineering signals (bugs, test gaps, migrations, technical debt, backlog items) are already known and tracked by the team — restating them adds no value. Focus on what the team doesn't already know: industry movements, competitive shifts, customer sentiment patterns, and market timing. Only reference internal signals when connecting them to an external trend (e.g., "the industry is moving toward X, which makes our current gap in Y more urgent").

### The Story
2-3 short sentences: what is the most important EXTERNAL insight this cycle? Lead with market shifts, competitive moves, customer behavior changes, or industry trends. Internal signals are already tracked and triaged — do NOT restate them. If the only strong signals are internal/engineering, say so briefly in one sentence and focus the rest on industry context and what it means for positioning.

### Technical Update
1-2 sentences only. Summarize the dominant internal engineering themes this cycle at a high level (e.g., "financial correctness and design system migration remain the top internal themes"). Do NOT restate individual tickets or bugs — the team already knows their backlog.

### Industry Validation
Which industry trends confirm or challenge the strongest signals? Use **bold** for trend names. Keep each point to 1-2 sentences max.

### Cross-Stream Patterns
What themes appear in both internal signals and external intelligence? Name specific streams and sources.

### Watch For
1-2 sentences on emerging business or market patterns to monitor.

Rules:
- Keep paragraphs to 2-3 sentences maximum — readers need to scan quickly
- Use **bold** for key terms and signal names
- Use the ### headers exactly as shown above
- Be specific: cite streams, sources, and data points
- No filler — every sentence should carry insight
- The reader already knows their own backlog. Never restate known issues as if they're discoveries. The narrative should feel like a market briefing, not a sprint retrospective.
- When internal signals dominate the input, extract the business context around them rather than describing them. Ask: "what external pressure makes this matter NOW?"`,
        messages: [
          {
            role: 'user',
            content: userContent,
          },
        ],
      })

      const textBlock = response.content.find((block) => block.type === 'text')
      if (!textBlock || textBlock.type !== 'text') {
        throw new LLMError('No text response from Anthropic', 'anthropic', 'generateNarrative')
      }

      return textBlock.text.trim()
    } catch (error) {
      if (error instanceof LLMError) throw error
      if (error instanceof Anthropic.RateLimitError) {
        throw new LLMRateLimitError('anthropic', 'generateNarrative')
      }
      if (error instanceof Anthropic.APIError && error.status === 529) {
        throw new LLMOverloadedError('anthropic', 'generateNarrative')
      }
      throw new LLMError(
        error instanceof Error ? error.message : 'Unknown error during narrative generation',
        'anthropic',
        'generateNarrative',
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
    try {
      const messages: Anthropic.MessageParam[] = [{ role: 'user', content: buildSuggestUserPrompt(input) }]
      let text = ''
      let container: string | undefined
      for (let turn = 0; turn < MAX_SEARCH_TURNS; turn++) {
        const response = await this.client.messages
          .stream({
            model: SCOPE_MODEL,
            max_tokens: 16000,
            output_config: { effort: 'low' },
            system: SUGGEST_SYSTEM_PROMPT,
            tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 6 }],
            messages,
            ...(container ? { container } : {}),
          })
          .finalMessage()
        text += response.content.map((block) => (block.type === 'text' ? block.text : '')).join('')
        if (response.stop_reason !== 'pause_turn') return parseSuggestions(text)
        // A long search pauses: send the turn back unchanged to continue it
        messages.push({ role: 'assistant', content: response.content })
        container = response.container?.id ?? container
      }
      throw new LLMError('The search took too long', 'anthropic', 'suggestSources')
    } catch (error) {
      if (error instanceof LLMError) throw error
      throw new LLMError(
        error instanceof Error ? error.message : 'Unknown error suggesting sources',
        'anthropic',
        'suggestSources',
        error,
      )
    }
  }
}
