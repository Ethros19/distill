import { z } from 'zod'
import { STREAM_VALUES } from '../stream-utils'

function dynamicStreamEnum() {
  if (STREAM_VALUES.length >= 2) {
    return z.enum(STREAM_VALUES as [string, string, ...string[]])
  }
  if (STREAM_VALUES.length === 1) {
    return z.literal(STREAM_VALUES[0])
  }
  return z.string()
}

// Input to the structurer
export interface RawInput {
  content: string
  source: string
  contributor: string
}

// Output from the structurer — matches the inputs table fields populated by AI
export const StructuredInputSchema = z.object({
  summary: z.string().describe('One-paragraph summary of the feedback'),
  type: z
    .enum(['feature_request', 'bug_report', 'praise', 'complaint', 'observation'])
    .describe('Category of the feedback'),
  themes: z.array(z.string()).describe('Array of theme keywords extracted from the content'),
  urgency: z.number().int().min(1).max(5).describe('Urgency score from 1 (low) to 5 (critical)'),
  confidence: z
    .number()
    .min(0)
    .max(1)
    .describe('Confidence in the structuring accuracy from 0.0 to 1.0'),
  is_feedback: z
    .boolean()
    .describe(
      'Whether the content is genuine product feedback (true) vs noise like login codes, transactional emails, auto-replies, CVs, spam (false)',
    ),
  stream: dynamicStreamEnum()
    .nullable()
    .optional()
    .describe(
      `Domain stream — one of: ${STREAM_VALUES.join(', ')}. Null if unclear.`,
    ),
})

export type StructuredInput = z.infer<typeof StructuredInputSchema>

// Input to the synthesizer — structured inputs ready for clustering
export interface SynthesisInput {
  id: string
  summary: string
  type: string
  themes: string[]
  urgency: number
  source: string
  notes?: string
  stream?: string
}

// Prior signal context for cross-synthesis dedup
export interface PriorSignal {
  statement: string
  status: string
  themes: string[]
  strength: number
  notes?: string
}

// Output from the synthesizer — a detected signal
export const LLMSignalSchema = z.object({
  statement: z.string().describe('One-line signal statement describing the pattern'),
  reasoning: z.string().describe('Why this pattern matters for the product'),
  evidence: z.array(z.string()).describe('Array of input IDs that support this signal'),
  suggested_action: z.string().describe('Recommended next step for the product team'),
  themes: z.array(z.string()).describe('Theme keywords associated with this signal'),
  strength: z.number().int().min(1).describe('Number of supporting inputs'),
})

export type LLMSignal = z.infer<typeof LLMSignalSchema>

export const SynthesisResultSchema = z.object({
  signals: z.array(LLMSignalSchema),
})

export type SynthesisResult = z.infer<typeof SynthesisResultSchema>

// ---------------------------------------------------------------------------
// Agent spec — a scoped, evidence-linked task drafted from a signal so a
// coding agent can pick it up. The shape lives in agent-brief-render.ts so the
// MCP server can share it without importing zod or the app.
// ---------------------------------------------------------------------------

export type { AgentSpec } from '../agent-brief-render'

/** Facts about one evidence input sent to the scoping model. No contributor emails. */
export interface ScopeEvidence {
  id: string
  type: string | null
  source: string
  stream: string | null
  summary: string | null
  /** Raw content, trimmed to a short excerpt */
  excerpt: string
  accountName: string | null
}

export interface ScopeSignalInput {
  statement: string
  reasoning: string
  suggestedAction: string | null
  themes: string[]
  strength: number
  accountCount: number
  arrTotal: number
  currency: string
  accounts: { name: string; arr: number | null; tier: string | null }[]
  evidence: ScopeEvidence[]
  /** Total evidence inputs on the signal, when more exist than are sent */
  totalEvidence?: number
  productContext?: string
}

const specLine = (max: number) => z.string().trim().min(1).max(max)

export const AgentSpecSchema = z.object({
  title: specLine(120).describe('Imperative task title, at most 80 characters'),
  problem: specLine(2000).describe('The user problem in plain words, grounded in the evidence'),
  goal: specLine(1000).describe('What is true once the task is done'),
  acceptance_criteria: z.array(specLine(400)).min(1).max(8).describe('2-6 testable statements'),
  out_of_scope: z.array(specLine(400)).max(8).describe('What this task deliberately does not cover'),
  open_questions: z.array(specLine(400)).max(8).describe('Unknowns to confirm before or during the work'),
  implementation_hints: z.array(specLine(400)).max(8).describe('Suggestions on approach; may be empty'),
  evidence_quotes: z
    .array(z.object({ input_id: z.string().min(1), quote: specLine(1000) }))
    .max(8)
    .describe('1-5 short verbatim quotes from the evidence, each with its input id'),
})
