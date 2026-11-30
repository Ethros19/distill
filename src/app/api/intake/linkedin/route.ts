import { NextRequest, NextResponse } from 'next/server'
import { eq, or } from 'drizzle-orm'
import { db } from '@/lib/db'
import { inputs } from '@/lib/schema'
import { structureInput } from '@/lib/structurer'
import { getLLMProviderAsync } from '@/lib/llm/provider-factory'
import { resolveAccountLink } from '@/lib/account-impact'
import {
  buildLinkedInPostContent,
  classifyLinkedInUrl,
  cleanLinkedInPostText,
  linkedInContentHash,
  linkedInUrlError,
  nameFromSlug,
  parseLinkedInPostUrl,
} from '@/lib/linkedin'

const MAX_TEXT_LENGTH = 10_000
const MAX_AUTHOR_LENGTH = 200

/**
 * Add one LinkedIn post that the user copied from their browser.
 *
 * Body: { text: string, url?: string, author?: string, contributor?: string }
 *
 * Distill never fetches the post: LinkedIn's terms bar automated access to its
 * pages. The link is only parsed, to dedup the post, date it and cite it.
 */
export async function POST(request: NextRequest) {
  try {
    let body: Record<string, unknown>
    try {
      body = await request.json()
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    const rawText = typeof body.text === 'string' ? body.text : ''
    const rawUrl = typeof body.url === 'string' ? body.url.trim() : ''
    const rawAuthor = typeof body.author === 'string' ? body.author.trim() : ''

    // Check the size before cleaning, so an oversized paste is turned away
    // without being read. Copied posts carry some interface text, so the raw
    // limit leaves room for it; the cleaned text is held to the real limit below.
    if (rawText.length > MAX_TEXT_LENGTH * 2) {
      return NextResponse.json(
        { error: `Post text too long (max ${MAX_TEXT_LENGTH} chars)` },
        { status: 413 },
      )
    }

    const text = cleanLinkedInPostText(rawText)
    if (!text) {
      return NextResponse.json(
        { error: 'Missing required field: text (paste the post text)' },
        { status: 400 },
      )
    }
    if (text.length > MAX_TEXT_LENGTH) {
      return NextResponse.json(
        { error: `Post text too long (max ${MAX_TEXT_LENGTH} chars)` },
        { status: 413 },
      )
    }
    if (rawAuthor.length > MAX_AUTHOR_LENGTH) {
      return NextResponse.json({ error: 'Author name too long' }, { status: 400 })
    }

    const ref = rawUrl ? parseLinkedInPostUrl(rawUrl) : null
    if (rawUrl && !ref) {
      return NextResponse.json(
        { error: linkedInUrlError(classifyLinkedInUrl(rawUrl)) },
        { status: 400 },
      )
    }

    const author = rawAuthor || nameFromSlug(ref?.authorSlug) || null
    const content = buildLinkedInPostContent({ text, author, url: ref?.canonicalUrl })
    const contentHash = linkedInContentHash(ref, content)

    const existing = await db.query.inputs.findFirst({
      where: ref
        ? or(eq(inputs.contentHash, contentHash), eq(inputs.feedUrl, ref.canonicalUrl))
        : eq(inputs.contentHash, contentHash),
    })
    if (existing) {
      return NextResponse.json(
        { error: 'This post has already been added', existingId: existing.id },
        { status: 409 },
      )
    }

    const contributor =
      author ||
      (typeof body.contributor === 'string' && body.contributor.trim()) ||
      'LinkedIn'

    // A post by a customer's company page or a named contact counts for that account
    const accountLink = await resolveAccountLink(contributor)

    const [inserted] = await db
      .insert(inputs)
      .values({
        rawContent: content,
        source: 'linkedin',
        contributor,
        contentHash,
        status: 'unprocessed',
        // Posts from other people are market signal until the structurer says otherwise.
        isFeedback: false,
        feedUrl: ref?.canonicalUrl ?? null,
        publishedAt: ref?.publishedAt ?? null,
        ...accountLink,
      })
      .returning()

    const provider = await getLLMProviderAsync()
    structureInput(content, 'linkedin', contributor, provider)
      .then(async (structured) => {
        await db
          .update(inputs)
          .set({
            summary: structured.summary,
            type: structured.type,
            themes: structured.themes,
            urgency: structured.urgency,
            confidence: structured.confidence,
            isFeedback: structured.is_feedback,
            stream: structured.stream ?? null,
            status: 'processed',
          })
          .where(eq(inputs.id, inserted.id))
      })
      .catch((error) => {
        console.error('Structuring failed for LinkedIn input', inserted.id, error)
      })

    return NextResponse.json(
      {
        id: inserted.id,
        status: 'unprocessed',
        author: contributor,
        url: ref?.canonicalUrl ?? null,
        publishedAt: ref?.publishedAt?.toISOString() ?? null,
      },
      { status: 201 },
    )
  } catch (error) {
    console.error('LinkedIn intake error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
