import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { desc, eq, inArray, or } from 'drizzle-orm'
import { db } from '@/lib/db'
import { inputs, syntheses } from '@/lib/schema'
import { structureLater } from '@/lib/structure-later'
import { resolveAccountLink } from '@/lib/account-impact'
import { webLink } from '@/lib/web-link'

/** Leaves room to structure the input after responding */
export const maxDuration = 60

/** An article is longer than a comment. As much as is kept of one from a feed. */
const MAX_CHARS = 10_000
const MAX_ARTICLE_CHARS = 20_000

const sha256 = (text: string) => crypto.createHash('sha256').update(text).digest('hex')
/** How a feed names an article: by its address, as the feed gave it */
const feedHash = (url: string) => sha256(url.trim().replace(/\/+$/, ''))

type Saved = typeof inputs.$inferSelect

/** A feed often has only the first lines of an article. The next synthesis then reads the pasted text in their place, so it still counts once. */
async function completeFeedItem(item: Saved, content: string): Promise<string> {
  const title = item.rawContent.split('\n')[0].trim()
  const text = title && !content.trimStart().startsWith(title) ? `${title}\n\n${content}` : content.trimStart()
  await db.update(inputs).set({ rawContent: text, source: 'url', isFeedback: false, status: 'unprocessed' }).where(eq(inputs.id, item.id))
  structureLater([{ id: item.id, content: text, source: 'url', contributor: item.contributor, keepStream: item.stream !== null }])
  return item.id
}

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
    const contentHash = sha256(content)

    // Check for duplicate
    const matches = await db.query.inputs.findMany({
      where: link
        ? or(inArray(inputs.contentHash, [contentHash, feedHash(link), feedHash(typedLink)]), inArray(inputs.feedUrl, [link, typedLink]))
        : eq(inputs.contentHash, contentHash),
    })
    // From a feed, and with less of the article than this
    const teaser = matches.find((m) => m.source === 'rss' && m.rawContent.length < content.length)
    const existing = matches.find((m) => m.source !== 'rss' || m.contentHash === contentHash) ?? (teaser ? undefined : matches[0])

    if (existing) {
      return NextResponse.json(
        { error: isArticle ? 'This article has already been added' : 'Duplicate content', existingId: existing.id },
        { status: 409 },
      )
    }

    if (teaser) {
      const last = await db.query.syntheses.findFirst({ columns: { createdAt: true }, orderBy: desc(syntheses.createdAt) })
      // One that a synthesis has already read stays as it was read, and this is added as new
      if (!last || teaser.createdAt > last.createdAt) {
        return NextResponse.json({ id: await completeFeedItem(teaser, content), status: 'unprocessed' }, { status: 201 })
      }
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
