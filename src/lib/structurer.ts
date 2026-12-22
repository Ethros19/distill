import crypto from 'crypto'
import type { LLMProvider } from './llm/provider'
import type { StructuredInput } from './llm/types'
import { StructuredInputSchema } from './llm/types'
import { getStreams } from './stream-config'

export async function structureInput(
  content: string,
  source: string,
  contributor: string,
  provider: LLMProvider,
): Promise<StructuredInput & { content_hash: string }> {
  const streams = await getStreams()
  const structured = await provider.structure({ content, source, contributor, streams })

  // Validate with Zod (belt-and-suspenders — provider should already validate)
  const validated = StructuredInputSchema.parse(structured)

  // A stream the workspace doesn't have means unclear, not a failed input
  const stream = streams.some((s) => s.id === validated.stream) ? validated.stream : null

  // Compute content hash for dedup
  const content_hash = crypto.createHash('sha256').update(content).digest('hex')

  return { ...validated, stream, content_hash }
}
