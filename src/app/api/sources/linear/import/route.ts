import { NextRequest, NextResponse } from 'next/server'
import {
  LINEAR_KINDS,
  LinearImportError,
  importLinearPage,
  structureLinearBatch,
  type LinearKind,
} from '@/lib/linear-import'

export const maxDuration = 300

/**
 * One step of a history import; the page calls this until it is finished.
 * { step: 'fetch', since, kind?, cursor? } saves a page of items, and
 * { step: 'structure' } runs the AI step on the next batch.
 */
export async function POST(request: NextRequest) {
  let body: { step?: unknown; since?: unknown; kind?: unknown; cursor?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  try {
    if (body.step === 'structure') return NextResponse.json(await structureLinearBatch())

    if (body.step === 'fetch') {
      const since = new Date(typeof body.since === 'string' ? body.since : NaN)
      if (Number.isNaN(since.getTime()) || since.getTime() > Date.now()) {
        return NextResponse.json({ error: 'Pick a start date in the past' }, { status: 422 })
      }
      const kind = (body.kind ?? LINEAR_KINDS[0]) as LinearKind
      if (!LINEAR_KINDS.includes(kind)) return NextResponse.json({ error: 'Unknown item type' }, { status: 422 })
      return NextResponse.json(await importLinearPage(kind, since, typeof body.cursor === 'string' ? body.cursor : null))
    }
    return NextResponse.json({ error: 'Unknown step' }, { status: 422 })
  } catch (error) {
    if (error instanceof LinearImportError) return NextResponse.json({ error: error.message }, { status: 502 })
    console.error('Linear import failed:', error)
    return NextResponse.json({ error: 'The import stopped. Start it again to carry on. Nothing is imported twice.' }, { status: 500 })
  }
}
