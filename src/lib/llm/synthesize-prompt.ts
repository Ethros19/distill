import { CONVERSATION_SOURCES } from '../source-roles'
import type { PriorSignal, SynthesisInput } from './types'

/** Shared by every provider, so they all follow the same rules */
export const SYNTHESIZE_SYSTEM_PROMPT = `You are a product intelligence analyst. Given conversations and other feedback, find what the team should know and act on, and write each finding as a signal.

CRITICAL RULES:
1. ONE SIGNAL PER TOPIC: Never produce multiple signals about the same subject. WRONG: 3 signals all about "onboarding". RIGHT: merge into one signal.
2. BE SPECIFIC: Name the exact gap, objection or opportunity. WRONG: "Reporting is a pain point". RIGHT: "Reports can't be scheduled, so teams rebuild them by hand each week".
3. ASSIGNABLE ACTIONS: WRONG: "Improve reporting". RIGHT: "Add weekly scheduled email delivery to saved reports".
4. 3-7 SIGNALS AT MOST: Merge aggressively, and return fewer when the evidence is thin.

CONVERSATIONS COME FIRST:
Notes from calls and meetings with customers, prospects, partners, investors and advisors are the strongest evidence. Read each one in full, including the details near the end.
- One conversation is enough for a signal when the point is specific and matters: a blocker, an objection, a condition for buying, a deadline, or concrete advice.
- Signals are not only product gaps. Pricing, positioning, sales objections, deal risks and advice from advisors count when they call for a decision or an action.
- Say who raised the point and in what setting when the notes make it clear. Never present one person's view as a pattern.
- Do not signal the team's own plans, demo script or descriptions of its product. Look for what the other side said, asked for or warned about.

OTHER FEEDBACK:
A signal based only on other feedback needs at least 2 inputs. Use it to strengthen or widen what the conversations show.

For each signal:
- statement: A specific, one-line finding (not a category summary)
- reasoning: Why this matters: what pain, risk or opportunity does it point to?
- evidence: IDs of the inputs that support it, copied exactly. Cite only inputs that directly support the statement.
- suggested_action: A concrete next step assignable to a team member. You can't see what work is already planned, so describe the outcome needed.
- themes: Theme keywords associated with the signal
- strength: The number of supporting inputs

Order by importance to the business, most important first.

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
Each input is tagged with a domain stream, after its source. When evidence for a signal spans multiple streams, say so in its reasoning: it often indicates a broader trend.

HANDLING INDUSTRY CONTEXT:
You may receive an "INDUSTRY CONTEXT" section with recent industry and market news. Use it to:
- Enrich reasoning with relevant market trends or competitor activity.
- Do NOT cite industry inputs as evidence, and do NOT generate a signal from industry context alone.

IMPORTANT: Respond with ONLY a JSON object in this exact format, no markdown or explanation:
{"signals": [{"statement": "...", "reasoning": "...", "evidence": ["id1", "id2"], "suggested_action": "...", "themes": ["theme1"], "strength": 2}]}`

/** Keeps one very long transcript from crowding out the rest */
export const MAX_CONVERSATION_CHARS = 12_000

const isConversation = (i: SynthesisInput) => CONVERSATION_SOURCES.includes(i.source)

function meta(i: SynthesisInput): string {
  return `[${i.id}] (${i.source}/${i.stream ?? 'unknown'}, ${i.type}, urgency:${i.urgency})`
}

export function buildSynthesizeUserPrompt(
  inputs: SynthesisInput[],
  priorSignals?: PriorSignal[],
  productContext?: string,
  industryInputs?: SynthesisInput[],
): string {
  const conversations = inputs.filter(isConversation)
  const other = inputs.filter((i) => !isConversation(i))
  const parts = [`Analyze these ${inputs.length} feedback inputs and synthesize signals.`]

  if (conversations.length > 0) {
    parts.push(
      `CONVERSATIONS (full notes):\n\n${conversations
        .map((i) => `${meta(i)}${i.notes ? ` | note: ${i.notes}` : ''}\n${(i.content || i.summary).slice(0, MAX_CONVERSATION_CHARS)}`)
        .join('\n\n---\n\n')}`,
    )
  }
  if (other.length > 0) {
    parts.push(
      `OTHER FEEDBACK:\n${other
        .map((i) => `${meta(i)} ${i.summary} | themes: ${i.themes.join(', ')}${i.notes ? ` | note: ${i.notes}` : ''}`)
        .join('\n')}`,
    )
  }
  if (productContext) {
    parts.push(`CURRENT PRODUCT STATE (features already shipped):\n${productContext}`)
  }
  if (priorSignals && priorSignals.length > 0) {
    parts.push(
      `PREVIOUSLY IDENTIFIED SIGNALS (already triaged by the team):\n${priorSignals
        .map((s) => `- [${s.status}] "${s.statement}" (strength: ${s.strength}, themes: ${s.themes.join(', ')})${s.notes ? ` | note: ${s.notes}` : ''}`)
        .join('\n')}`,
    )
  }
  if (industryInputs && industryInputs.length > 0) {
    parts.push(
      `INDUSTRY CONTEXT (background news: use for market awareness, not as evidence):\n${industryInputs
        .map((i) => `(${i.stream}, urgency:${i.urgency}) ${i.summary} | themes: ${i.themes.join(', ')}`)
        .join('\n')}`,
    )
  }
  return parts.join('\n\n')
}
