import type { GenerateTextInput, LLMProvider } from '../llm/provider'
import type { ExplainErrorInput } from '../llm/explain-prompt'
import type { SourceSuggestion } from '../llm/suggest-prompt'
import type { RawInput, StructuredInput, SynthesisInput, LLMSignal, PriorSignal, AgentSpec, ScopeSignalInput } from '../llm/types'
import { finalizeAgentSpec } from '../llm/agent-brief-prompt'

export class MockProvider implements LLMProvider {
  async structure(input: RawInput): Promise<StructuredInput> {
    return {
      summary: `Summary of: ${input.content.substring(0, 100)}`,
      type: 'observation',
      themes: ['general-feedback'],
      urgency: 3,
      confidence: 0.8,
      is_feedback: true,
    }
  }

  async synthesize(inputs: SynthesisInput[], _priorSignals?: PriorSignal[], _productContext?: string): Promise<LLMSignal[]> {
    return [
      {
        statement: `Pattern detected across ${inputs.length} inputs`,
        reasoning: 'Mock reasoning for testing purposes',
        evidence: inputs.map((i) => i.id),
        suggested_action: 'Review the synthesized inputs manually',
        themes: [...new Set(inputs.flatMap((i) => i.themes))],
        strength: inputs.length,
      },
    ]
  }

  async generateNarrative(_signals: LLMSignal[], _industryContext: SynthesisInput[], _productContext?: string): Promise<string> {
    return '## Synthesis Narrative\n\nMock narrative for testing.'
  }

  async scopeSignal(input: ScopeSignalInput): Promise<AgentSpec> {
    // Deterministic draft built from the signal, run through the same validation as real providers
    const quoted = input.evidence.find((e) => e.excerpt.trim().length >= 8)
    return finalizeAgentSpec(
      {
        title: input.suggestedAction || input.statement,
        problem: input.reasoning,
        goal: `Resolve: ${input.statement}`,
        acceptance_criteria: [
          `The behaviour described in "${input.statement}" no longer occurs`,
          'Tests cover the new behaviour',
        ],
        out_of_scope: [],
        open_questions: ['Mock provider: confirm scope with the team'],
        implementation_hints: [],
        evidence_quotes: quoted ? [{ input_id: quoted.id, quote: quoted.excerpt.trim().slice(0, 120) }] : [],
      },
      input,
    )
  }

  async generateText(input: GenerateTextInput): Promise<string> {
    return `Mock text for: ${input.prompt.slice(0, 80)}`
  }

  async explainError(input: ExplainErrorInput): Promise<string> {
    return `Mock explanation for ${input.source}: ${input.error.slice(0, 80)}`
  }

  async suggestSources(): Promise<SourceSuggestion[]> {
    return [{ name: 'Example', url: 'https://example.com/feed', category: null, reason: 'Mock suggestion' }]
  }
}
