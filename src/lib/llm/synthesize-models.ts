/** Claude models offered for finding signals. Safe to import in the browser. */
export const SYNTHESIZE_MODELS = [
  { value: 'claude-opus-5-6', label: 'Opus 5.6', hint: 'Recommended. Strong results at a lower cost.' },
  { value: 'claude-fable-5-2', label: 'Fable 5.2', hint: 'Most thorough. Costs 2 to 3 times more per run and takes a few minutes.' },
] as const

export const DEFAULT_SYNTHESIZE_MODEL = 'claude-opus-5-6'
