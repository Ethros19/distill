import type { ExplainErrorInput } from './explain-prompt'
import type { FindFeedInput } from './find-feed-prompt'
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

/** How much news one weekly run may hold, about 250,000 tokens. A guard against a flood, far above a normal week. */
export const MAX_READ_CHARS = 1_000_000

export interface LLMProvider {
  /** Set when the models take in less than MAX_READ_CHARS */
  maxReadChars?: number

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

  /**
   * Search the web for where a dead feed's publication can be read now.
   * Unverified: callers must check each address. Only for providers that can search.
   */
  findFeed?(input: FindFeedInput): Promise<string[]>
}
