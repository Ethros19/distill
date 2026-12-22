import type { ExplainErrorInput } from './explain-prompt'
import type { SourceSuggestion, SuggestSourcesInput } from './suggest-prompt'
import type { RawInput, StructuredInput, SynthesisInput, LLMSignal, PriorSignal, AgentSpec, ScopeSignalInput } from './types'

export interface LLMProvider {
  /** Structure raw feedback into normalized fields */
  structure(input: RawInput): Promise<StructuredInput>

  /** Cluster structured inputs into actionable signals */
  synthesize(inputs: SynthesisInput[], priorSignals?: PriorSignal[], productContext?: string, industryInputs?: SynthesisInput[]): Promise<LLMSignal[]>

  /** Generate a synthesis narrative connecting signals to industry context */
  generateNarrative(signals: LLMSignal[], industryContext: SynthesisInput[], productContext?: string): Promise<string>

  /** Scope one signal into a task brief a coding agent can pick up */
  scopeSignal(input: ScopeSignalInput): Promise<AgentSpec>

  /** Explain a connection error in plain English with a suggested fix (source doctor) */
  explainError(input: ExplainErrorInput): Promise<string>

  /** Suggest new sources to follow. Unverified: callers must check each one */
  suggestSources(input: SuggestSourcesInput): Promise<SourceSuggestion[]>
}
