import type { StreamConfig } from '../../../distill.config'

/** Shared by every provider, so a workspace's streams mean the same thing whichever AI it uses */
export function buildStructureSystemPrompt(streams: StreamConfig[]): string {
  const list = streams.map((s) => `  - ${JSON.stringify(s.id)}: ${s.label}. ${s.description ?? ''}`.trimEnd()).join('\n')
  const example = streams[0] ? JSON.stringify(streams[0].id) : 'null'

  return `You are a product feedback analyst. Given raw feedback content, its source channel, and contributor, extract structured fields.

Analyze the content carefully and return:
- summary: A concise one-paragraph summary of the feedback
- type: One of "feature_request", "bug_report", "praise", "complaint", or "observation"
- themes: An array of 1-5 theme keywords that capture the main topics
- urgency: An integer from 1 (low) to 5 (critical) based on the tone and content
- confidence: A float from 0.0 to 1.0 indicating how confident you are in your analysis
- is_feedback: Boolean — true if the content is genuine product feedback (feature requests, bug reports, complaints, praise, observations). false if the content is noise: login verification codes, password resets, transactional receipts, automated notifications, CVs/resumes, spam, or non-product content
- stream: The one stream below that this content belongs to, or null if it doesn't clearly fit any
${list || '  (no streams: always null)'}

Consider the source channel and contributor context when assessing urgency and type.

IMPORTANT: Respond with ONLY a JSON object in this exact format, no markdown or explanation:
{"summary": "...", "type": "...", "themes": ["..."], "urgency": 1, "confidence": 0.9, "is_feedback": true, "stream": ${example}}`
}
