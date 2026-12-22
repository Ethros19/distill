import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { inputs } from '@/lib/schema'
import { structureLater } from '@/lib/structure-later'
import { resolveAccountLink } from '@/lib/account-impact'

/** Leaves room to structure the input after responding */
export const maxDuration = 60

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { content, source, contributor } = body

    // Validate required fields
    if (!content || !source || !contributor) {
      return NextResponse.json(
        { error: 'Missing required fields: content, source, contributor' },
        { status: 400 },
      )
    }

    // Validate content length
    if (content.length > 10_000) {
      return NextResponse.json(
        { error: 'Content too long (max 10000 chars)' },
        { status: 413 },
      )
    }

    // Compute SHA256 content hash for dedup
    const contentHash = crypto.createHash('sha256').update(content).digest('hex')

    // Check for duplicate
    const existing = await db.query.inputs.findFirst({
      where: eq(inputs.contentHash, contentHash),
    })

    if (existing) {
      return NextResponse.json(
        { error: 'Duplicate content', existingId: existing.id },
        { status: 409 },
      )
    }

    // Link to a customer account (by email domain or account name) for revenue weighting
    const accountLink = await resolveAccountLink(contributor)

    // Insert unprocessed record
    const result = await db
      .insert(inputs)
      .values({
        rawContent: content,
        source,
        contributor,
        contentHash,
        status: 'unprocessed',
        ...accountLink,
      })
      .returning()

    const inputId = result[0].id

    structureLater([{ id: inputId, content, source, contributor }])

    return NextResponse.json({ id: inputId, status: 'unprocessed' }, { status: 201 })
  } catch (error) {
    console.error('Paste intake error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
