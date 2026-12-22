import Anthropic from '@anthropic-ai/sdk'
import { EXPLAIN_SYSTEM_PROMPT, buildExplainUserPrompt, type ExplainErrorInput } from '../llm/explain-prompt'
import { SUGGEST_SYSTEM_PROMPT, buildSuggestUserPrompt, parseSuggestions, type SourceSuggestion, type SuggestSourcesInput } from '../llm/suggest-prompt'
import type { LLMProvider } from '../llm/provider'
import type { RawInput, StructuredInput, SynthesisInput, LLMSignal, PriorSignal, AgentSpec, ScopeSignalInput } from '../llm/types'
import { StructuredInputSchema, SynthesisResultSchema } from '../llm/types'
import { LLMError, LLMRateLimitError, LLMOverloadedError } from '../llm/errors'
import { buildStreamPromptList, STREAM_VALUES } from '../stream-utils'
import { SCOPE_SYSTEM_PROMPT, buildScopeUserPrompt, finalizeAgentSpec } from '../llm/agent-brief-prompt'

const STRUCTURE_MODEL = process.env.ANTHROPIC_STRUCTURE_MODEL || 'claude-haiku-5-5'
const SYNTHESIZE_MODEL = process.env.ANTHROPIC_SYNTHESIZE_MODEL || 'claude-sonnet-5-6'
const NARRATIVE_MODEL = process.env.ANTHROPIC_NARRATIVE_MODEL || 'claude-opus-5-6'
const SCOPE_MODEL = process.env.ANTHROPIC_SCOPE_MODEL || SYNTHESIZE_MODEL

// Claude 5.x models think adaptively by default, and thinking counts toward
// max_tokens, so limits leave room for it on top of the expected text.

const MAX_SEARCH_TURNS = 4

const STRUCTURE_SYSTEM_PROMPT = `You are a product feedback analyst. Given raw feedback content, its source channel, and contributor, extract structured fields.

Analyze the content carefully and return:
- summary: A concise one-paragraph summary of the feedback
- type: One of "feature_request", "bug_report", "praise", "complaint", or "observation"
- themes: An array of 1-5 theme keywords that capture the main topics
- urgency: An integer from 1 (low) to 5 (critical) based on the tone and content
- confidence: A float from 0.0 to 1.0 indicating how confident you are in your analysis
- is_feedback: Boolean — true if the content is genuine product feedback (feature requests, bug reports, complaints, praise, observations). false if the content is noise: login verification codes, password resets, transactional receipts, automated notifications, CVs/resumes, spam, or non-product content
- stream: Classify the domain stream of this content. Use one of:
  ${buildStreamPromptList()}.
  Use null if the content doesn't clearly fit any stream.

Consider the source channel and contributor context when assessing urgency and type.

IMPORTANT: Respond with ONLY a JSON object in this exact format, no markdown or explanation:
{"summary": "...", "type": "...", "themes": ["..."], "urgency": 1, "confidence": 0.9, "is_feedback": true, "stream": "product"}`

const SYNTHESIZE_SYSTEM_PROMPT = `You are a product intelligence analyst. Given a set of structured feedback inputs, identify recurring patterns and synthesize them into actionable signals.

CRITICAL RULES:
1. ONE SIGNAL PER TOPIC: Never produce multiple signals about the same subject. WRONG: 3 signals all about "budget". RIGHT: merge into one signal.
2. BE SPECIFIC: Name the exact feature gap. WRONG: "Budget management is a pain point". RIGHT: "No spending limits causes surprise invoices".
3. ASSIGNABLE ACTIONS: WRONG: "Improve budget". RIGHT: "Add budget cap field with alerts at 80%/100%".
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

CROSS-STREAM ANALYSIS:
Each input has a domain stream (${STREAM_VALUES.join(', ')}) indicating its source domain.
When evidence for a signal spans multiple streams, highlight this as a cross-stream pattern in the signal's reasoning. Cross-stream signals often indicate broader trends. Pay special attention to themes that bridge related sub-verticals.

HANDLING INDUSTRY CONTEXT:
You may receive an "INDUSTRY CONTEXT" section with recent industry and market intelligence from RSS feeds. Use it to:
- Enrich signal reasoning with relevant market trends (e.g., "This aligns with the broader industry shift toward X").
- Identify if a user pain point is being validated by market movements or competitor activity.
- Do NOT cite industry inputs as evidence[] for signals -- evidence must only contain feedback input IDs.
- Do NOT generate signals based solely on industry context with no feedback support.

IMPORTANT: Respond with ONLY a JSON object in this exact format, no markdown or explanation:
{"signals": [{"statement": "...", "reasoning": "...", "evidence": ["id1", "id2"], "suggested_action": "...", "themes": ["theme1"], "strength": 2}]}`

function stripCodeBlock(text: string): string {
  const match = text.match(/```(?:json)?\s*\n?([\s\S]*?)\n?\s*```/)
  return match ? match[1].trim() : text.trim()
}

export class AnthropicProvider implements LLMProvider {
  private client: Anthropic

  constructor(apiKey: string) {
    this.client = new Anthropic({ apiKey })
  }

  async structure(input: RawInput): Promise<StructuredInput> {
    try {
      const response = await this.client.messages.create({
        model: STRUCTURE_MODEL,
        max_tokens: 4096,
        output_config: { effort: 'low' },
        system: STRUCTURE_SYSTEM_PROMPT,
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
      const inputContext = inputs
        .map(
          (i) =>
            `[${i.id}] (${i.source}/${i.stream ?? 'unknown'}, ${i.type}, urgency:${i.urgency}) ${i.summary} | themes: ${i.themes.join(', ')}${i.notes ? ` | note: ${i.notes}` : ''}`,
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

      if (industryInputs && industryInputs.length > 0) {
        const industryContext = industryInputs
          .map((i) => `[${i.id}] (${i.stream}, urgency:${i.urgency}) ${i.summary} | themes: ${i.themes.join(', ')}`)
          .join('\n')
        userContent += `\n\nINDUSTRY CONTEXT (background trends from RSS/industry feeds -- use for market awareness, not as direct evidence for signals):\n${industryContext}`
      }

      const response = await this.client.messages.create({
        model: SYNTHESIZE_MODEL,
        max_tokens: 16000,
        system: SYNTHESIZE_SYSTEM_PROMPT,
        messages: [
          {
            role: 'user',
            content: userContent,
          },
        ],
      })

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
            model: SYNTHESIZE_MODEL,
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
