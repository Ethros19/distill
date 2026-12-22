import { NextRequest, NextResponse } from 'next/server'
import { LLMError } from '@/lib/llm/errors'
import { redact } from '@/lib/source-doctor/types'
import { proposeStreams } from '@/lib/stream-proposals'

export const maxDuration = 120

/** Propose streams from a company description. Nothing is saved until the user saves them. */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const name = typeof body?.companyName === 'string' ? body.companyName.trim().slice(0, 200) : ''
  const description = typeof body?.description === 'string' ? body.description.trim() : ''
  if (description.length < 20) {
    return NextResponse.json({ error: 'Add a sentence or two about what the company does first.' }, { status: 422 })
  }

  try {
    const streams = await proposeStreams({ name, description })
    if (streams.length === 0) {
      return NextResponse.json({ error: "The AI didn't return usable streams. Try again." }, { status: 502 })
    }
    return NextResponse.json({ streams })
  } catch (error) {
    console.error('Stream proposal failed:', error)
    const reason = error instanceof LLMError || error instanceof Error ? ` ${redact(error.message)}` : ''
    return NextResponse.json({ error: `Couldn't suggest streams.${reason}` }, { status: 502 })
  }
}
