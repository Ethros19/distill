import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { Resend } from 'resend'
import { eq, or } from 'drizzle-orm'
import { db } from '@/lib/db'
import { inputs } from '@/lib/schema'
import { structureInput } from '@/lib/structurer'
import { AnthropicProvider } from '@/lib/providers/anthropic'
import {
  cleanLinkedInEmailBody,
  extractLinkedInArticleUrls,
  extractLinkedInPostRefs,
  isLinkedInNotificationEmail,
  linkedInArticleContentHash,
  linkedInSenderName,
  linkedInContentHash,
  nameFromSlug,
} from '@/lib/linkedin'

export async function POST(request: NextRequest) {
  try {
    // Create the client per request, not at module load: the Resend
    // constructor throws without an API key, which fails `next build` in any
    // environment where RESEND_API_KEY is not set (e.g. Vercel previews).
    const resend = new Resend(process.env.RESEND_API_KEY!)

    // CRITICAL: Use request.text() not request.json() — signature is over raw bytes
    const rawBody = await request.text()

    const svixId = request.headers.get('svix-id')
    const svixTimestamp = request.headers.get('svix-timestamp')
    const svixSignature = request.headers.get('svix-signature')

    if (!svixId || !svixTimestamp || !svixSignature) {
      return NextResponse.json({ error: 'Missing webhook headers' }, { status: 400 })
    }

    // Replay attack prevention: reject webhooks older than 5 minutes
    const timestampSeconds = parseInt(svixTimestamp, 10)
    const now = Math.floor(Date.now() / 1000)
    if (Math.abs(now - timestampSeconds) > 300) {
      return NextResponse.json({ error: 'Webhook too old' }, { status: 401 })
    }

    // Verify signature using Resend SDK (throws on invalid signature)
    try {
      resend.webhooks.verify({
        payload: rawBody,
        headers: {
          id: svixId,
          timestamp: svixTimestamp,
          signature: svixSignature,
        },
        webhookSecret: process.env.RESEND_WEBHOOK_SECRET!,
      })
    } catch {
      return NextResponse.json({ error: 'Signature verification failed' }, { status: 401 })
    }

    // Parse the verified payload
    let event: Record<string, unknown>
    try {
      event = JSON.parse(rawBody)
    } catch {
      return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 })
    }

    // Only process email.received events — acknowledge others with 200
    if (event.type !== 'email.received') {
      return NextResponse.json({ status: 'ignored' })
    }

    const email = (event.data || event.email) as {
      from: string
      to: string[]
      subject?: string
      message_id?: string
      id?: string
    } | undefined

    if (!email) {
      return NextResponse.json({ status: 'ignored' })
    }

    // Fetch full email body from Resend Received Emails API
    // (webhook payload only contains metadata, not the body)
    const emailId = email.id || email.message_id || (event.id as string)
    let emailBody = ''

    try {
      const fullEmail = await resend.emails.receiving.get(emailId)
      emailBody = (fullEmail.data as Record<string, unknown> | null)?.text as string
        || (fullEmail.data as Record<string, unknown> | null)?.html as string
        || ''
    } catch (error) {
      console.error('Failed to fetch email body from Resend API:', error)
      // Continue with subject-only content — cron can retry structuring later
    }

    // LinkedIn notification emails (sent by LinkedIn, or forwarded on by the
    // user) become LinkedIn inputs: footer stripped, post linked and dated.
    const isLinkedIn = isLinkedInNotificationEmail({ from: email.from, body: emailBody })
    const linkedInPost = isLinkedIn
      ? (() => {
          const refs = extractLinkedInPostRefs(emailBody)
          return refs.length === 1 ? refs[0] : null
        })()
      : null
    // Newsletter emails link an article rather than a post. One article link
    // gives the input its source link and its dedup key.
    const linkedInArticle = isLinkedIn && !linkedInPost
      ? (() => {
          const urls = extractLinkedInArticleUrls(emailBody)
          return urls.length === 1 ? urls[0] : null
        })()
      : null
    const linkedInUrl = linkedInPost?.canonicalUrl ?? linkedInArticle
    const body = isLinkedIn ? cleanLinkedInEmailBody(emailBody) : emailBody

    // Combine subject + body as content
    const content = [email.subject, body].filter(Boolean).join('\n\n')

    if (!content) {
      return NextResponse.json({ status: 'skipped', reason: 'empty content' })
    }

    // Compute SHA256 hash for dedup (a single LinkedIn post hashes on its id,
    // so it dedups against the same post pasted in by hand)
    const contentHash = isLinkedIn
      ? linkedInArticle
        ? linkedInArticleContentHash(linkedInArticle)
        : linkedInContentHash(linkedInPost, content)
      : crypto.createHash('sha256').update(content).digest('hex')

    const source = isLinkedIn ? 'linkedin' : 'email'
    const contributor = isLinkedIn
      ? nameFromSlug(linkedInPost?.authorSlug)
        || linkedInSenderName({ from: email.from, body: emailBody })
        || 'LinkedIn notification'
      : email.from

    // Check for duplicate content
    const existing = await db.query.inputs.findFirst({
      where: linkedInUrl
        ? or(eq(inputs.contentHash, contentHash), eq(inputs.feedUrl, linkedInUrl))
        : eq(inputs.contentHash, contentHash),
    })

    if (existing) {
      // Return 200 (not 409) — Resend expects 200 to stop retrying
      return NextResponse.json({ status: 'duplicate', existingId: existing.id })
    }

    // Insert new input record
    const result = await db.insert(inputs).values({
      rawContent: content,
      source,
      contributor,
      contentHash,
      status: 'unprocessed',
      ...(isLinkedIn && {
        isFeedback: false,
        feedUrl: linkedInUrl ?? null,
        publishedAt: linkedInPost?.publishedAt ?? null,
      }),
    }).returning()

    const inputId = result[0].id

    // Fire async structuring — does NOT block webhook response
    const provider = new AnthropicProvider(process.env.ANTHROPIC_API_KEY!)
    structureInput(content, source, contributor, provider)
      .then(async (structured) => {
        await db.update(inputs).set({
          summary: structured.summary,
          type: structured.type,
          themes: structured.themes,
          urgency: structured.urgency,
          confidence: structured.confidence,
          isFeedback: structured.is_feedback,
          stream: structured.stream ?? null,
          status: 'processed',
        }).where(eq(inputs.id, inputId))
      })
      .catch((error) => {
        // Log but don't affect webhook response — cron catches stragglers
        console.error('Structuring failed for input', inputId, error)
      })

    return NextResponse.json({ id: inputId, status: 'unprocessed' })
  } catch (error) {
    console.error('Webhook handler error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
