/** The provider call that failed */
export type LLMOperation = 'structure' | 'synthesize' | 'generateNarrative' | 'scopeSignal' | 'explainError' | 'generateText' | 'suggestSources'

export class LLMError extends Error {
  constructor(
    message: string,
    public readonly provider: string,
    public readonly operation: LLMOperation,
    public readonly cause?: unknown,
  ) {
    super(message)
    this.name = 'LLMError'
  }
}

export class LLMRateLimitError extends LLMError {
  retryAfter?: number

  constructor(provider: string, operation: LLMOperation, retryAfter?: number) {
    super(`Rate limited by ${provider}`, provider, operation)
    this.name = 'LLMRateLimitError'
    this.retryAfter = retryAfter
  }
}

export class LLMOverloadedError extends LLMError {
  constructor(provider: string, operation: LLMOperation) {
    super(`${provider} is temporarily overloaded — this is a provider-wide issue, not your account. Try again in a minute or two.`, provider, operation)
    this.name = 'LLMOverloadedError'
  }
}
