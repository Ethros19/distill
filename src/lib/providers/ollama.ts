import type { GenerateTextInput, LLMProvider } from '../llm/provider'
import { EXPLAIN_SYSTEM_PROMPT, buildExplainUserPrompt, type ExplainErrorInput } from '../llm/explain-prompt'
import { SUGGEST_SYSTEM_PROMPT, buildSuggestUserPrompt, parseSuggestions, type SourceSuggestion, type SuggestSourcesInput } from '../llm/suggest-prompt'
import type { RawInput, StructuredInput, SynthesisInput, LLMSignal, PriorSignal, AgentSpec, ScopeSignalInput } from '../llm/types'
import { StructuredInputSchema, SynthesisResultSchema } from '../llm/types'
import { buildStructureSystemPrompt } from '../llm/structure-prompt'
import { LLMError } from '../llm/errors'
import { SCOPE_SYSTEM_PROMPT, buildScopeUserPrompt, finalizeAgentSpec } from '../llm/agent-brief-prompt'

const BASE_URL = process.env.OLLAMA_BASE_URL || 'http://localhost:11434'
const STRUCTURE_MODEL = process.env.OLLAMA_STRUCTURE_MODEL || 'llama3.2'
const SYNTHESIZE_MODEL = process.env.OLLAMA_SYNTHESIZE_MODEL || 'llama3.2'
const NARRATIVE_MODEL = process.env.OLLAMA_NARRATIVE_MODEL || 'llama3.2'
const SCOPE_MODEL = process.env.OLLAMA_SCOPE_MODEL || SYNTHESIZE_MODEL

const SYNTHESIZE_SYSTEM_PROMPT = `You are a product intelligence analyst. Given a set of structured feedback inputs, identify recurring patterns and synthesize them into actionable signals.

CRITICAL RULES:
1. ONE SIGNAL PER TOPIC: Never produce multiple signals about the same subject. WRONG: 3 signals all about "onboarding". RIGHT: merge into one signal.
2. BE SPECIFIC: Name the exact feature gap. WRONG: "Reporting is a pain point". RIGHT: "Reports can't be scheduled, so teams rebuild them by hand each week".
3. ASSIGNABLE ACTIONS: WRONG: "Improve reporting". RIGHT: "Add weekly scheduled email delivery to saved reports".
4. MAX 3-7 SIGNALS: Merge aggressively.

For each signal you detect:
- statement: A specific, one-line finding that names the exact gap or pain point (not a category summary)
- reasoning: Why this matters — what user pain or business impact does it cause?
- evidence: Array of input IDs that support this signal
- suggested_action: A concrete next step assignable to a team member
- themes: Theme keywords associated with the signal
- strength: The number of supporting inputs

Look for:
- Specific feature gaps or missing capabilities cited by multiple users
- Workflow bottlenecks where users describe concrete friction
- Escalating urgency patterns indicating growing pain
- Complementary requests that point to the same underlying need

Only report signals supported by at least 2 inputs. Order by strength (strongest first).

HANDLING PRODUCT CONTEXT:
You may receive a "CURRENT PRODUCT STATE" section listing features already shipped. Use it to:
- NEVER signal a feature gap that is already listed as shipped/built.
- Focus on what is specifically MISSING or BROKEN relative to what exists.
- If feedback mentions a feature that exists, check whether the request is about a missing sub-feature or enhancement rather than the feature itself.

HANDLING PREVIOUSLY IDENTIFIED SIGNALS:
You may receive a list of signals the team has already triaged. For each:
- "acknowledged" or "in_progress": Do NOT re-surface this signal unless new inputs show SIGNIFICANT escalation (e.g., urgency jumped, new users affected, or a meaningfully different angle). If you do re-surface it, explain what changed.
- "resolved": Do NOT re-surface unless new inputs indicate a regression or the fix did not address the issue.
- If no prior signals are provided, ignore this section.

You MUST respond with valid JSON only. No markdown formatting, no explanation, just the JSON object.
IMPORTANT: Respond with ONLY a JSON object in this exact format, no markdown or explanation:
{"signals": [{"statement": "...", "reasoning": "...", "evidence": ["id1", "id2"], "suggested_action": "...", "themes": ["theme1"], "strength": 2}]}`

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

  async synthesize(inputs: SynthesisInput[], priorSignals?: PriorSignal[], productContext?: string): Promise<LLMSignal[]> {
    try {
      const inputContext = inputs
        .map(
          (i) =>
            `[${i.id}] (${i.source}, ${i.type}, urgency:${i.urgency}) ${i.summary} | themes: ${i.themes.join(', ')}${i.notes ? ` | note: ${i.notes}` : ''}`,
        )
        .join('\n')

      let userContent = `Analyze these ${inputs.length} feedback inputs and synthesize signals:\n\n${inputContext}`

      if (productContext) {
        userContent += `\n\nCURRENT PRODUCT STATE (features already shipped):\n${productContext}`
      }

      if (priorSignals && priorSignals.length > 0) {
        const priorContext = priorSignals
          .map((s) => `- [${s.status}] "${s.statement}" (strength: ${s.strength}, themes: ${s.themes.join(', ')})${s.notes ? ` | note: ${s.notes}` : ''}`)
          .join('\n')
        userContent += `\n\nPREVIOUSLY IDENTIFIED SIGNALS (already triaged by the team):\n${priorContext}`
      }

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
