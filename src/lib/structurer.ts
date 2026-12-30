import crypto from 'crypto'
import type { LLMProvider } from './llm/provider'
import type { StructuredInput } from './llm/types'
import { StructuredInputSchema } from './llm/types'
import { getStreams } from './stream-config'
import { kindOfMail } from './private-mail'

/** 'message' is mail sent to the company that isn't feedback or news. The synthesis leaves it out. */
type Structured = Omit<StructuredInput, 'type'> & { type: StructuredInput['type'] | 'message'; content_hash: string }

export async function structureInput(
  content: string,
  source: string,
  contributor: string,
  provider: LLMProvider,
): Promise<Structured> {
  const streams = await getStreams()
  const structured = await provider.structure({ content, source, contributor, streams })

  // Validate with Zod (belt-and-suspenders — provider should already validate)
  const validated = StructuredInputSchema.parse(structured)

  // A stream the workspace doesn't have means unclear, not a failed input
  const stream = streams.some((s) => s.id === validated.stream) ? validated.stream : null

  // Compute content hash for dedup
  const content_hash = crypto.createHash('sha256').update(content).digest('hex')

  // A page from the web is news, even when it reads like an opinion about a product
  if (source === 'url') return { ...validated, is_feedback: false, stream, content_hash }

  // Feedback always counts, so only the rest is checked
  if (source === 'email' && !validated.is_feedback) {
    const kind = await kindOfMail(content, contributor, provider)
    // What a possible customer asks for counts like feedback, so it can become a signal
    if (kind === 'enquiry') return { ...validated, is_feedback: true, stream, content_hash }
    // Without a stream it stays off the news pages too
    if (kind === 'other') return { ...validated, type: 'message', stream: null, content_hash }
  }
  return { ...validated, stream, content_hash }
}
