import type { ExplainErrorInput } from './explain-prompt'
import type { SourceSuggestion, SuggestSourcesInput } from './suggest-prompt'
import type { RawInput, StructuredInput, SynthesisInput, LLMSignal, PriorSignal, AgentSpec, ScopeSignalInput } from './types'

export interface GenerateTextInput {
  system: string
  prompt: string
  /**
   * 'fast' for short, frequent work; 'best' where quality matters more than
   * cost; 'deep' for the weekly synthesis, on the strongest model
   */
  quality: 'fast' | 'best' | 'deep'
}

export interface LLMProvider {
  /** Plain text in, plain text out, for one-off tasks that own their prompt and parsing */
  generateText(input: GenerateTextInput): Promise<string>

  /** Structure raw feedback into normalized fields */
  structure(input: RawInput): Promise<StructuredInput>

  /** Cluster structured inputs into actionable signals */
  synthesize(inputs: SynthesisInput[], priorSignals?: PriorSignal[], productContext?: string): Promise<LLMSignal[]>

  /** Scope one signal into a task brief a coding agent can pick up */
  scopeSignal(input: ScopeSignalInput): Promise<AgentSpec>

  /** Explain a connection error in plain English with a suggested fix (source doctor) */
  explainError(input: ExplainErrorInput): Promise<string>

  /** Suggest new sources to follow. Unverified: callers must check each one */
  suggestSources(input: SuggestSourcesInput): Promise<SourceSuggestion[]>
}
