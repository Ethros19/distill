import { NextResponse } from 'next/server'
import { LLMError } from '@/lib/llm/errors'
import { redact } from '@/lib/source-doctor/types'
import { suggestSources } from '@/lib/source-suggestions'

export const maxDuration = 300

/** Find new sources worth following. Adds nothing: each one is added from the dashboard. */
export async function POST() {
  try {
    return NextResponse.json(await suggestSources())
  } catch (error) {
    console.error('Source suggestions failed:', error)
    const reason = error instanceof LLMError ? ` ${redact(error.message)}` : ''
    return NextResponse.json({ error: `Couldn't look for new sources.${reason}` }, { status: 502 })
  }
}
