import type { GenerateTextInput, LLMProvider } from '../llm/provider'
import { EXPLAIN_SYSTEM_PROMPT, buildExplainUserPrompt, type ExplainErrorInput } from '../llm/explain-prompt'
import { SUGGEST_SYSTEM_PROMPT, buildSuggestUserPrompt, parseSuggestions, type SourceSuggestion, type SuggestSourcesInput } from '../llm/suggest-prompt'
import type { RawInput, StructuredInput, SynthesisInput, LLMSignal, PriorSignal, AgentSpec, ScopeSignalInput } from '../llm/types'
import { StructuredInputSchema, SynthesisResultSchema } from '../llm/types'
import { buildStructureSystemPrompt } from '../llm/structure-prompt'
import { SYNTHESIZE_SYSTEM_PROMPT, buildSynthesizeUserPrompt } from '../llm/synthesize-prompt'
import { LLMError } from '../llm/errors'
import { SCOPE_SYSTEM_PROMPT, buildScopeUserPrompt, finalizeAgentSpec } from '../llm/agent-brief-prompt'

const BASE_URL = process.env.OLLAMA_BASE_URL || 'http://localhost:11434'
const STRUCTURE_MODEL = process.env.OLLAMA_STRUCTURE_MODEL || 'llama3.2'
const SYNTHESIZE_MODEL = process.env.OLLAMA_SYNTHESIZE_MODEL || 'llama3.2'
const NARRATIVE_MODEL = process.env.OLLAMA_NARRATIVE_MODEL || 'llama3.2'
const SCOPE_MODEL = process.env.OLLAMA_SCOPE_MODEL || SYNTHESIZE_MODEL

function stripCodeBlock(text: string): string {
  const match = text.match(/```(?:json)?\s*\n?([\s\S]*?)\n?\s*```/)
  return match ? match[1].trim() : text.trim()
}

export class OllamaProvider implements LLMProvider {
  private baseUrl: string

  constructor() {
    this.baseUrl = BASE_URL
  }

  async structure(input: RawInput): Promise<StructuredInput> {
    try {
      const response = await fetch(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: STRUCTURE_MODEL,
          stream: false,
          format: 'json',
          messages: [
            { role: 'system', content: buildStructureSystemPrompt(input.streams) },
            {
              role: 'user',
              content: `Source: ${input.source}\nContributor: ${input.contributor}\n\nFeedback:\n${input.content}`,
            },
          ],
        }),
      })

      if (!response.ok) {
        throw new LLMError(
          `Ollama returned ${response.status}: ${response.statusText}`,
          'ollama',
          'structure',
        )
      }

      const data = await response.json()
      const content = data?.message?.content
      if (!content) {
        throw new LLMError('No content in Ollama response', 'ollama', 'structure')
      }

      const parsed = JSON.parse(stripCodeBlock(content))
      return StructuredInputSchema.parse(parsed)
    } catch (error) {
      if (error instanceof LLMError) throw error
      throw new LLMError(
        error instanceof Error ? error.message : 'Unknown error during structuring',
        'ollama',
        'structure',
        error,
      )
    }
  }

  async synthesize(inputs: SynthesisInput[], priorSignals?: PriorSignal[], productContext?: string, industryInputs?: SynthesisInput[]): Promise<LLMSignal[]> {
    try {
      const userContent = buildSynthesizeUserPrompt(inputs, priorSignals, productContext, industryInputs)

      const response = await fetch(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: SYNTHESIZE_MODEL,
          stream: false,
          format: 'json',
          messages: [
            { role: 'system', content: SYNTHESIZE_SYSTEM_PROMPT },
            {
              role: 'user',
              content: userContent,
            },
          ],
        }),
      })

      if (!response.ok) {
        throw new LLMError(
          `Ollama returned ${response.status}: ${response.statusText}`,
          'ollama',
          'synthesize',
        )
      }

      const data = await response.json()
      const content = data?.message?.content
      if (!content) {
        throw new LLMError('No content in Ollama response', 'ollama', 'synthesize')
      }

      const parsed = JSON.parse(stripCodeBlock(content))
      const result = SynthesisResultSchema.parse(parsed)
      return result.signals
    } catch (error) {
      if (error instanceof LLMError) throw error
      throw new LLMError(
        error instanceof Error ? error.message : 'Unknown error during synthesis',
        'ollama',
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

      const response = await fetch(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: NARRATIVE_MODEL,
          stream: false,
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
        }),
      })

      if (!response.ok) {
        throw new LLMError(
          `Ollama returned ${response.status}: ${response.statusText}`,
          'ollama',
          'generateNarrative',
        )
      }

      const data = await response.json()
      const content = data?.message?.content
      if (!content) {
        throw new LLMError('No content in Ollama response', 'ollama', 'generateNarrative')
      }

      return content.trim()
    } catch (error) {
      if (error instanceof LLMError) throw error
      throw new LLMError(
        error instanceof Error ? error.message : 'Unknown error during narrative generation',
        'ollama',
        'generateNarrative',
        error,
      )
    }
  }

  async scopeSignal(input: ScopeSignalInput): Promise<AgentSpec> {
    try {
      const response = await fetch(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: SCOPE_MODEL,
          stream: false,
          format: 'json',
          messages: [
            { role: 'system', content: SCOPE_SYSTEM_PROMPT },
            { role: 'user', content: buildScopeUserPrompt(input) },
          ],
        }),
      })

      if (!response.ok) {
        throw new LLMError(
          `Ollama returned ${response.status}: ${response.statusText}`,
          'ollama',
          'scopeSignal',
        )
      }

      const data = await response.json()
      const content = data?.message?.content
      if (!content) {
        throw new LLMError('No content in Ollama response', 'ollama', 'scopeSignal')
      }

      return finalizeAgentSpec(JSON.parse(stripCodeBlock(content)), input)
    } catch (error) {
      if (error instanceof LLMError) throw error
      throw new LLMError(
        error instanceof Error ? error.message : 'Unknown error while drafting the agent brief',
        'ollama',
        'scopeSignal',
        error,
      )
    }
  }

  async generateText(input: GenerateTextInput): Promise<string> {
    try {
      const response = await fetch(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: input.quality === 'best' ? SYNTHESIZE_MODEL : STRUCTURE_MODEL,
          stream: false,
          messages: [
            { role: 'system', content: input.system },
            { role: 'user', content: input.prompt },
          ],
        }),
      })
      if (!response.ok) {
        throw new LLMError(`Ollama returned ${response.status}: ${response.statusText}`, 'ollama', 'generateText')
      }
      const data = (await response.json()) as { message?: { content?: string } }
      const text = data.message?.content
      if (!text) throw new LLMError('No content in Ollama response', 'ollama', 'generateText')
      return text.trim()
    } catch (error) {
      if (error instanceof LLMError) throw error
      throw new LLMError(
        error instanceof Error ? error.message : 'Unknown error generating text',
        'ollama',
        'generateText',
        error,
      )
    }
  }

  async explainError(input: ExplainErrorInput): Promise<string> {
    try {
      const response = await fetch(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: STRUCTURE_MODEL,
          stream: false,
          messages: [
            { role: 'system', content: EXPLAIN_SYSTEM_PROMPT },
            { role: 'user', content: buildExplainUserPrompt(input) },
          ],
        }),
      })
      if (!response.ok) {
        throw new LLMError(`Ollama returned ${response.status}: ${response.statusText}`, 'ollama', 'explainError')
      }
      const data = (await response.json()) as { message?: { content?: string } }
      const content = data.message?.content
      if (!content) throw new LLMError('No content in Ollama response', 'ollama', 'explainError')
      return content.trim()
    } catch (error) {
      if (error instanceof LLMError) throw error
      throw new LLMError(
        error instanceof Error ? error.message : 'Unknown error explaining error',
        'ollama',
        'explainError',
        error,
      )
    }
  }

  /** From the model's own knowledge: no web search here, so expect fewer to pass the checks */
  async suggestSources(input: SuggestSourcesInput): Promise<SourceSuggestion[]> {
    try {
      const response = await fetch(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: SYNTHESIZE_MODEL,
          stream: false,
          messages: [
            { role: 'system', content: SUGGEST_SYSTEM_PROMPT },
            { role: 'user', content: buildSuggestUserPrompt(input) },
          ],
        }),
      })
      if (!response.ok) {
        throw new LLMError(`Ollama returned ${response.status}: ${response.statusText}`, 'ollama', 'suggestSources')
      }
      const data = (await response.json()) as { message?: { content?: string } }
      return parseSuggestions(data.message?.content ?? '')
    } catch (error) {
      if (error instanceof LLMError) throw error
      throw new LLMError(
        error instanceof Error ? error.message : 'Unknown error suggesting sources',
        'ollama',
        'suggestSources',
        error,
      )
    }
  }
}
