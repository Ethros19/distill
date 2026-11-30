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
import {
  MAX_FORWARDED_MESSAGES,
  emailBodyText,
  isAttachedEmail,
  parseAttachedEmail,
  type ForwardedMessage,
} from '@/lib/forwarded-email'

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
      const data = fullEmail.data as { text?: string | null; html?: string | null } | null
      emailBody = data ? emailBodyText(data) : ''
    } catch (error) {
      console.error('Failed to fetch email body from Resend API:', error)
      // Continue with subject-only content — cron can retry structuring later
    }

    // Messages forwarded as .eml attachments (a bulk forward) each become
    // their own input.
    const attached = await fetchAttachedEmails(resend, emailId)

    // A bulk forward's own body is empty: store only what it carried.
    if (attached.length > 0 && !emailBody.trim()) {
      const results = []
      for (const message of attached) {
        results.push(await ingestEmail(message))
      }
      return NextResponse.json({ status: 'ok', inputs: results })
    }

    const result = await ingestEmail({ from: email.from, subject: email.subject ?? '', body: emailBody })
    if (attached.length > 0) {
      const results = [result]
      for (const message of attached) {
        results.push(await ingestEmail(message))
      }
      return NextResponse.json({ status: 'ok', inputs: results })
    }
    return NextResponse.json(result)
  } catch (error) {
    console.error('Webhook handler error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

type IngestResult =
  | { id: string; status: 'unprocessed' }
  | { status: 'duplicate'; existingId: string }
  | { status: 'skipped'; reason: string }

/** Download and parse the emails attached to a received email, if any. */
async function fetchAttachedEmails(resend: Resend, emailId: string): Promise<ForwardedMessage[]> {
  let attachments: { filename?: string | null; content_type?: string | null; download_url?: string }[] = []
  try {
    const listed = await resend.emails.receiving.attachments.list({ emailId })
    attachments = (listed.data?.data ?? []) as typeof attachments
  } catch (error) {
    console.error('Failed to list attachments for', emailId, error)
    return []
  }

  const emails = attachments.filter(isAttachedEmail)
  if (emails.length > MAX_FORWARDED_MESSAGES) {
    console.warn(`Email ${emailId} carries ${emails.length} attached emails; reading the first ${MAX_FORWARDED_MESSAGES}`)
  }

  const messages: ForwardedMessage[] = []
  for (const attachment of emails.slice(0, MAX_FORWARDED_MESSAGES)) {
    if (!attachment.download_url?.startsWith('https://')) continue
    try {
      const response = await fetch(attachment.download_url, { signal: AbortSignal.timeout(15000) })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const message = await parseAttachedEmail(await response.arrayBuffer())
      if (message) messages.push(message)
    } catch (error) {
      console.error('Failed to read attached email', attachment.filename, error)
    }
  }
  return messages
}

/** Store one email as an input: dedup, insert, then structure in the background. */
async function ingestEmail(message: ForwardedMessage): Promise<IngestResult> {
  const { from, subject } = message
  const emailBody = message.body

  // LinkedIn notification emails (sent by LinkedIn, or forwarded on by the
  // user) become LinkedIn inputs: footer stripped, post linked and dated.
  const isLinkedIn = isLinkedInNotificationEmail({ from, body: emailBody })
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
  const content = [subject, body].filter(Boolean).join('\n\n')

  if (!content) {
    return { status: 'skipped', reason: 'empty content' }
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
      || linkedInSenderName({ from, body: emailBody })
      || 'LinkedIn notification'
    : from

  // Check for duplicate content
  const existing = await db.query.inputs.findFirst({
    where: linkedInUrl
      ? or(eq(inputs.contentHash, contentHash), eq(inputs.feedUrl, linkedInUrl))
      : eq(inputs.contentHash, contentHash),
  })

  if (existing) {
    // Reported with a 200 (not 409) — Resend expects 200 to stop retrying
    return { status: 'duplicate', existingId: existing.id }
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

  return { id: inputId, status: 'unprocessed' }
}
