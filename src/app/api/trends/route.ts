import { NextRequest, NextResponse } from 'next/server'
import { LLMOverloadedError, LLMRateLimitError } from '@/lib/llm/errors'
import { isQuarter } from '@/lib/quarter'
import { stepReport } from '@/lib/trends'

export const maxDuration = 300

/** One step of a quarter's report. The page calls again until it is written. */
export async function POST(request: NextRequest) {
  const body: unknown = await request.json().catch(() => null)
  const quarter = (body as { quarter?: unknown } | null)?.quarter
  if (!isQuarter(quarter)) return NextResponse.json({ error: 'Choose a quarter' }, { status: 400 })
  try {
    return NextResponse.json(await stepReport(quarter))
  } catch (error) {
    console.error('Trend report failed:', error)
    const busy = error instanceof LLMOverloadedError || error instanceof LLMRateLimitError
    return NextResponse.json(
      { error: busy ? 'The AI provider is busy. Try again in a few minutes.' : 'The report could not be written. What was read so far is kept, so you can try again.' },
      { status: busy ? 503 : 500 },
    )
  }
}
