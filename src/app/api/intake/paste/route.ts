import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { eq, or } from 'drizzle-orm'
import { db } from '@/lib/db'
import { inputs } from '@/lib/schema'
import { structureLater } from '@/lib/structure-later'
import { resolveAccountLink } from '@/lib/account-impact'
import { webLink } from '@/lib/web-link'

/** Leaves room to structure the input after responding */
export const maxDuration = 60

/** An article is longer than a comment. As much as is kept of one from a feed. */
const MAX_CHARS = 10_000
const MAX_ARTICLE_CHARS = 20_000

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { content, source } = body
    // A published page, pasted by hand
    const isArticle = source === 'url'
    const typedLink = isArticle && typeof body.url === 'string' ? body.url.trim() : ''
    const link = typedLink ? webLink(typedLink) : null
    if (typedLink && !link) {
      return NextResponse.json({ error: "That link isn't a web address" }, { status: 400 })
    }
    const contributor =
      body.contributor || (isArticle ? (link ? new URL(link).hostname.replace(/^www\./, '') : 'dashboard') : undefined)

    // Validate required fields
    if (!content || !source || !contributor) {
      return NextResponse.json(
        { error: 'Missing required fields: content, source, contributor' },
        { status: 400 },
      )
    }

    // Validate content length
    const max = isArticle ? MAX_ARTICLE_CHARS : MAX_CHARS
    if (content.length > max) {
      return NextResponse.json(
        { error: `Content too long (max ${max} chars)` },
        { status: 413 },
      )
    }

    // Compute SHA256 content hash for dedup
    const contentHash = crypto.createHash('sha256').update(content).digest('hex')

    // Check for duplicate
    const existing = await db.query.inputs.findFirst({
      where: link ? or(eq(inputs.contentHash, contentHash), eq(inputs.feedUrl, link)) : eq(inputs.contentHash, contentHash),
    })

    if (existing) {
      return NextResponse.json(
        { error: isArticle ? 'This article has already been added' : 'Duplicate content', existingId: existing.id },
        { status: 409 },
      )
    }

    // Link to a customer account (by email domain or account name) for revenue weighting
    // An article's publisher isn't a customer speaking.
    const accountLink = isArticle ? {} : await resolveAccountLink(contributor)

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
        ...(isArticle ? { isFeedback: false, feedUrl: link } : {}),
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
