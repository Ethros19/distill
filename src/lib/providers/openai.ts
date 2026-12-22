import OpenAI from 'openai'
import { EXPLAIN_SYSTEM_PROMPT, buildExplainUserPrompt, type ExplainErrorInput } from '../llm/explain-prompt'
import { SUGGEST_SYSTEM_PROMPT, buildSuggestUserPrompt, parseSuggestions, type SourceSuggestion, type SuggestSourcesInput } from '../llm/suggest-prompt'
import type { GenerateTextInput, LLMProvider } from '../llm/provider'
import type { RawInput, StructuredInput, SynthesisInput, LLMSignal, PriorSignal, AgentSpec, ScopeSignalInput } from '../llm/types'
import { StructuredInputSchema, SynthesisResultSchema } from '../llm/types'
import { buildStructureSystemPrompt } from '../llm/structure-prompt'
import { SYNTHESIZE_SYSTEM_PROMPT, buildSynthesizeUserPrompt } from '../llm/synthesize-prompt'
import { LLMError, LLMRateLimitError } from '../llm/errors'
import { AGENT_SPEC_JSON_SCHEMA, SCOPE_SYSTEM_PROMPT, buildScopeUserPrompt, finalizeAgentSpec } from '../llm/agent-brief-prompt'

const STRUCTURE_MODEL = process.env.OPENAI_STRUCTURE_MODEL || 'gpt-4o-mini'
const SYNTHESIZE_MODEL = process.env.OPENAI_SYNTHESIZE_MODEL || 'gpt-4o'
const NARRATIVE_MODEL = process.env.OPENAI_NARRATIVE_MODEL || 'gpt-4o'
const SCOPE_MODEL = process.env.OPENAI_SCOPE_MODEL || SYNTHESIZE_MODEL

// JSON schemas for OpenAI structured outputs (strict: true requires additionalProperties: false)
const structuredInputSchema = (streamIds: string[]) => ({
  type: 'object',
  properties: {
    summary: { type: 'string', description: 'One-paragraph summary of the feedback' },
    type: {
      type: 'string',
      enum: ['feature_request', 'bug_report', 'praise', 'complaint', 'observation'],
      description: 'Category of the feedback',
    },
    themes: {
      type: 'array',
      items: { type: 'string' },
      description: 'Array of theme keywords extracted from the content',
    },
    urgency: {
      type: 'integer',
      description: 'Urgency score from 1 (low) to 5 (critical)',
    },
    confidence: {
      type: 'number',
      description: 'Confidence in the structuring accuracy from 0.0 to 1.0',
    },
    is_feedback: {
      type: 'boolean',
      description:
        'true if genuine product feedback (feature requests, bug reports, complaints, praise, observations). false if noise: login codes, password resets, transactional receipts, automated notifications, CVs/resumes, spam',
    },
    stream: {
      type: ['string', 'null'],
      enum: [...streamIds, null],
      description: 'Id of the stream it belongs to, or null if unclear',
    },
  },
  required: ['summary', 'type', 'themes', 'urgency', 'confidence', 'is_feedback', 'stream'],
  additionalProperties: false,
})

const SYNTHESIS_RESULT_JSON_SCHEMA = {
  type: 'object',
  properties: {
    signals: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          statement: { type: 'string', description: 'One-line signal statement describing the pattern' },
          reasoning: { type: 'string', description: 'Why this pattern matters for the product' },
          evidence: {
            type: 'array',
            items: { type: 'string' },
            description: 'Array of input IDs that support this signal',
          },
          suggested_action: { type: 'string', description: 'Recommended next step for the product team' },
          themes: {
            type: 'array',
            items: { type: 'string' },
            description: 'Theme keywords associated with this signal',
          },
          strength: { type: 'integer', description: 'Number of supporting inputs' },
        },
        required: ['statement', 'reasoning', 'evidence', 'suggested_action', 'themes', 'strength'],
        additionalProperties: false,
      },
    },
  },
  required: ['signals'],
  additionalProperties: false,
} as const

export class OpenAIProvider implements LLMProvider {
  private client: OpenAI

  constructor(apiKey: string) {
    this.client = new OpenAI({ apiKey })
  }

  async structure(input: RawInput): Promise<StructuredInput> {
    try {
      const response = await this.client.chat.completions.create({
        model: STRUCTURE_MODEL,
        messages: [
          { role: 'system', content: buildStructureSystemPrompt(input.streams) },
          {
            role: 'user',
            content: `Source: ${input.source}\nContributor: ${input.contributor}\n\nFeedback:\n${input.content}`,
          },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: 'StructuredInput',
            schema: structuredInputSchema(input.streams.map((s) => s.id)),
            strict: true,
          },
        },
      })

      const content = response.choices[0]?.message?.content
      if (!content) {
        throw new LLMError('No content in OpenAI response', 'openai', 'structure')
      }

      return StructuredInputSchema.parse(JSON.parse(content))
    } catch (error) {
      if (error instanceof LLMError) throw error
      if (error instanceof OpenAI.RateLimitError) {
        throw new LLMRateLimitError('openai', 'structure')
      }
      throw new LLMError(
        error instanceof Error ? error.message : 'Unknown error during structuring',
        'openai',
        'structure',
        error,
      )
    }
  }

  async synthesize(inputs: SynthesisInput[], priorSignals?: PriorSignal[], productContext?: string, industryInputs?: SynthesisInput[]): Promise<LLMSignal[]> {
    try {
      const userContent = buildSynthesizeUserPrompt(inputs, priorSignals, productContext, industryInputs)

      const response = await this.client.chat.completions.create({
        model: SYNTHESIZE_MODEL,
        messages: [
          { role: 'system', content: SYNTHESIZE_SYSTEM_PROMPT },
          {
            role: 'user',
            content: userContent,
          },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: 'SynthesisResult',
            schema: SYNTHESIS_RESULT_JSON_SCHEMA,
            strict: true,
          },
        },
      })

      const content = response.choices[0]?.message?.content
      if (!content) {
        throw new LLMError('No content in OpenAI response', 'openai', 'synthesize')
      }

      const result = SynthesisResultSchema.parse(JSON.parse(content))
      return result.signals
    } catch (error) {
      if (error instanceof LLMError) throw error
      if (error instanceof OpenAI.RateLimitError) {
        throw new LLMRateLimitError('openai', 'synthesize')
      }
      throw new LLMError(
        error instanceof Error ? error.message : 'Unknown error during synthesis',
        'openai',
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

      const response = await this.client.chat.completions.create({
        model: NARRATIVE_MODEL,
        messages: [
          {
            role: 'system',
            content: `You are a business intelligence narrator for a product leader. Given a set of synthesized signals and the industry context that shaped them, write a 2-4 paragraph markdown narrative that:

1. Summarizes what the signals collectively mean for the business — what is the overall story about market position, customers, and competitive landscape? Development/engineering signals should be mentioned only if they create direct business risk.
2. Identifies which industry trends validate or challenge the strongest signals — prioritize market, customer, and competitive intelligence over internal tooling.
3. Highlights cross-cutting themes appearing in both signals and industry intelligence — emphasize business and industry patterns over engineering patterns.
4. Ends with a forward-looking "watch for" statement about emerging business or market patterns.

Write in clear, direct prose. Use markdown formatting (bold for emphasis, not headers). Do not use bullet points — write flowing paragraphs. Do not include a title or heading. The narrative should feel like an executive brief, not a list. IMPORTANT: Downweight development pipeline, testing, CI/CD, and internal tooling signals. Elevate business, market, customer, and industry signals.`,
          },
          {
            role: 'user',
            content: userContent,
          },
        ],
      })

      const content = response.choices[0]?.message?.content
      if (!content) {
        throw new LLMError('No content in OpenAI response', 'openai', 'generateNarrative')
      }

      return content.trim()
    } catch (error) {
      if (error instanceof LLMError) throw error
      if (error instanceof OpenAI.RateLimitError) {
        throw new LLMRateLimitError('openai', 'generateNarrative')
      }
      throw new LLMError(
        error instanceof Error ? error.message : 'Unknown error during narrative generation',
        'openai',
        'generateNarrative',
        error,
      )
    }
  }

  async scopeSignal(input: ScopeSignalInput): Promise<AgentSpec> {
    try {
      const response = await this.client.chat.completions.create({
        model: SCOPE_MODEL,
        messages: [
          { role: 'system', content: SCOPE_SYSTEM_PROMPT },
          { role: 'user', content: buildScopeUserPrompt(input) },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: 'AgentSpec',
            schema: AGENT_SPEC_JSON_SCHEMA,
            strict: true,
          },
        },
      })

      const content = response.choices[0]?.message?.content
      if (!content) {
        throw new LLMError('No content in OpenAI response', 'openai', 'scopeSignal')
      }

      return finalizeAgentSpec(JSON.parse(content), input)
    } catch (error) {
      if (error instanceof LLMError) throw error
      if (error instanceof OpenAI.RateLimitError) {
        throw new LLMRateLimitError('openai', 'scopeSignal')
      }
      throw new LLMError(
        error instanceof Error ? error.message : 'Unknown error while drafting the agent brief',
        'openai',
        'scopeSignal',
        error,
      )
    }
  }

  async generateText(input: GenerateTextInput): Promise<string> {
    try {
      const response = await this.client.chat.completions.create({
        model: input.quality === 'best' ? SYNTHESIZE_MODEL : STRUCTURE_MODEL,
        messages: [
          { role: 'system', content: input.system },
          { role: 'user', content: input.prompt },
        ],
      })
      const text = response.choices[0]?.message?.content
      if (!text) throw new LLMError('No content in OpenAI response', 'openai', 'generateText')
      return text.trim()
    } catch (error) {
      if (error instanceof LLMError) throw error
      throw new LLMError(
        error instanceof Error ? error.message : 'Unknown error generating text',
        'openai',
        'generateText',
        error,
      )
    }
  }

  async explainError(input: ExplainErrorInput): Promise<string> {
    try {
      const response = await this.client.chat.completions.create({
        model: STRUCTURE_MODEL,
        max_tokens: 300,
        messages: [
          { role: 'system', content: EXPLAIN_SYSTEM_PROMPT },
          { role: 'user', content: buildExplainUserPrompt(input) },
        ],
      })
      const content = response.choices[0]?.message?.content
      if (!content) throw new LLMError('No content in OpenAI response', 'openai', 'explainError')
      return content.trim()
    } catch (error) {
      if (error instanceof LLMError) throw error
      throw new LLMError(
        error instanceof Error ? error.message : 'Unknown error explaining error',
        'openai',
        'explainError',
        error,
      )
    }
  }

  /** From the model's own knowledge: no web search here, so expect fewer to pass the checks */
  async suggestSources(input: SuggestSourcesInput): Promise<SourceSuggestion[]> {
    try {
      const response = await this.client.chat.completions.create({
        model: SYNTHESIZE_MODEL,
        messages: [
          { role: 'system', content: SUGGEST_SYSTEM_PROMPT },
          { role: 'user', content: buildSuggestUserPrompt(input) },
        ],
      })
      return parseSuggestions(response.choices[0]?.message?.content ?? '')
    } catch (error) {
      if (error instanceof LLMError) throw error
      throw new LLMError(
        error instanceof Error ? error.message : 'Unknown error suggesting sources',
        'openai',
        'suggestSources',
        error,
      )
    }
  }
}
