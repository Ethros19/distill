import { NextRequest, NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { signals } from '@/lib/schema'
import { draftAgentSpec, loadBriefContext, renderBriefPayload } from '@/lib/agent-brief'
import { LLMError, LLMOverloadedError, LLMRateLimitError } from '@/lib/llm/errors'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function findSignal(id: string) {
  const [signal] = await db.select().from(signals).where(eq(signals.id, id))
  return signal
}

/** The current brief: the drafted spec if there is one, otherwise a basic brief built from the signal. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    if (!UUID_REGEX.test(id)) {
      return NextResponse.json({ error: 'Invalid UUID format' }, { status: 400 })
    }
    const signal = await findSignal(id)
    if (!signal) {
      return NextResponse.json({ error: 'Signal not found' }, { status: 404 })
    }
    const ctx = await loadBriefContext(signal)
    return NextResponse.json(renderBriefPayload(ctx, signal.agentSpec ?? null, signal.agentSpecGeneratedAt ?? null))
  } catch (error) {
    console.error('Agent brief error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

/** Draft (or redraft) the brief with the configured LLM and store it on the signal. */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!UUID_REGEX.test(id)) {
    return NextResponse.json({ error: 'Invalid UUID format' }, { status: 400 })
  }

  try {
    const signal = await findSignal(id)
    if (!signal) {
      return NextResponse.json({ error: 'Signal not found' }, { status: 404 })
    }
    return NextResponse.json(await draftAgentSpec(signal))
  } catch (error) {
    console.error('Agent brief draft failed:', error)
    if (error instanceof LLMOverloadedError) {
      return NextResponse.json(
        { error: 'The AI provider is temporarily overloaded (provider-wide, not your account). Try again in a minute or two.' },
        { status: 503 },
      )
    }
    if (error instanceof LLMRateLimitError) {
      return NextResponse.json({ error: 'Rate limited by the AI provider. Try again shortly.' }, { status: 429 })
    }
    if (error instanceof LLMError) {
      // Unparseable or incomplete JSON from the model comes through as a ZodError or SyntaxError cause
      const badOutput = error.cause instanceof SyntaxError || (error.cause instanceof Error && error.cause.name === 'ZodError')
      return NextResponse.json(
        {
          error: badOutput
            ? 'The AI provider returned a brief that could not be used. Try drafting again.'
            : `The AI provider failed: ${error.message}`,
        },
        { status: 502 },
      )
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Drafting the brief failed' },
      { status: 500 },
    )
  }
}
