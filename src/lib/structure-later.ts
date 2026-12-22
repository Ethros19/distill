import { after } from 'next/server'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { getLLMProviderAsync } from '@/lib/llm/provider-factory'
import { inputs } from '@/lib/schema'
import { structureInput } from '@/lib/structurer'

export interface PendingInput {
  id: string
  content: string
  source: string
  contributor: string
  /** Leave the stream alone when intake already set it (e.g. from the feed's category) */
  keepStream?: boolean
}

/** Model calls in flight at once per batch, so a busy feed doesn't hit rate limits */
const CONCURRENCY = 4

/**
 * Structure saved inputs once the response has been sent. `after` keeps the
 * serverless function alive until this finishes; a bare promise is frozen with
 * the function when it responds. Failures stay 'unprocessed' for the daily cron.
 */
export function structureLater(pending: PendingInput[]): void {
  if (pending.length === 0) return
  after(async () => {
    let provider: Awaited<ReturnType<typeof getLLMProviderAsync>>
    try {
      provider = await getLLMProviderAsync()
    } catch (error) {
      console.error('Structuring skipped, no AI provider:', error)
      return
    }

    const queue = [...pending]
    const worker = async () => {
      for (let input = queue.shift(); input; input = queue.shift()) {
        try {
          const s = await structureInput(input.content, input.source, input.contributor, provider)
          await db
            .update(inputs)
            .set({
              summary: s.summary,
              type: s.type,
              themes: s.themes,
              urgency: s.urgency,
              confidence: s.confidence,
              isFeedback: s.is_feedback,
              ...(input.keepStream ? {} : { stream: s.stream ?? null }),
              status: 'processed',
            })
            .where(eq(inputs.id, input.id))
        } catch (error) {
          console.error(`Structuring failed for ${input.source} input`, input.id, error)
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker))
  })
}
