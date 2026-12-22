import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { Resend } from 'resend'
import { eq, or } from 'drizzle-orm'
import { db } from '@/lib/db'
import { inputs } from '@/lib/schema'
import { structureInput } from '@/lib/structurer'
import { getEmailConfig } from '@/lib/integration-config'
import { getLLMProviderAsync } from '@/lib/llm/provider-factory'
import { resolveAccountLink } from '@/lib/account-impact'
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
  MAX_ATTACHED_EMAIL_BYTES,
  MAX_FORWARDED_MESSAGES,
  emailBodyText,
  isAttachedEmail,
  parseAttachedEmail,
  type ForwardedMessage,
} from '@/lib/forwarded-email'

// A bulk forward downloads and stores up to MAX_FORWARDED_MESSAGES emails.
export const maxDuration = 60

export async function POST(request: NextRequest) {
  try {
    // Create the client per request, not at module load: the Resend
    // constructor throws without an API key, which fails `next build` in any
    // environment without one (e.g. Vercel previews).
    const { apiKey, webhookSecret } = await getEmailConfig()
    if (!apiKey || !webhookSecret) {
      return NextResponse.json({ error: 'Email intake is not configured' }, { status: 503 })
    }
    const resend = new Resend(apiKey)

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
        webhookSecret,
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
      email_id?: string
      message_id?: string
      id?: string
    } | undefined

    if (!email) {
      return NextResponse.json({ status: 'ignored' })
    }

    // Resend's email.received event names the received email's id `email_id`;
    // that id is what the Received Emails API takes. `message_id` is the
    // email's Message-ID header, which the API rejects, so it is never used.
    // (`id` is kept as a fallback for older payloads.)
    const emailId = email.email_id || email.id || null

    // Fetch full email body from Resend Received Emails API
    // (webhook payload only contains metadata, not the body)
    let emailBody = ''
    if (emailId) {
      try {
        const fullEmail = await resend.emails.receiving.get(emailId)
        // The SDK reports API errors in the result instead of throwing
        if (fullEmail.error) {
          console.error(`Failed to fetch email ${emailId} from Resend: ${fullEmail.error.name}: ${fullEmail.error.message}`)
        }
        const data = fullEmail.data as { text?: string | null; html?: string | null } | null
        emailBody = data ? emailBodyText(data) : ''
      } catch (error) {
        console.error('Failed to fetch email body from Resend API:', error)
        // Continue with subject-only content — cron can retry structuring later
      }
    } else {
      console.error('email.received event has no email_id; storing the subject only', email.message_id ?? '')
    }

    // Messages forwarded as .eml attachments (a bulk forward) each become
    // their own input. Without an id there is nothing to list, and a retry
    // would carry no id either, so the subject alone is stored.
    let attachments: AttachedEmailRef[] = []
    if (emailId) {
      try {
        attachments = await listAttachedEmails(resend, emailId)
      } catch (error) {
        console.error('Failed to list attachments for', emailId, error)
        // An empty email is most likely a bulk forward: fail so Resend retries
        // rather than drop every message in it. An email with a body of its own
        // is still stored, as it was before attachments were read.
        if (!emailBody.trim()) {
          return NextResponse.json({ error: 'Could not read attachments' }, { status: 500 })
        }
      }
    }

    const results: IngestResult[] = []
    // A bulk forward's own body is empty: store only what it carried.
    if (attachments.length === 0 || emailBody.trim()) {
      results.push(await ingestEmail({ from: email.from, subject: email.subject ?? '', body: emailBody }))
    }
    if (attachments.length === 0) return NextResponse.json(results[0])

    const { results: attachedResults, failed } = await ingestAttachedEmails(attachments)
    results.push(...attachedResults)
    if (failed > 0) {
      // Whatever was stored stays stored; a retry skips it as a duplicate and
      // picks up the messages that failed to download.
      console.error(`Email ${emailId}: ${failed} attached email(s) failed to download; asking Resend to retry`)
      return NextResponse.json({ error: 'Some attached emails could not be read', inputs: results }, { status: 500 })
    }
    return NextResponse.json({ status: 'ok', inputs: results })
  } catch (error) {
    console.error('Webhook handler error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

type IngestResult =
  | { id: string; status: 'unprocessed' }
  | { status: 'duplicate'; existingId: string }
  | { status: 'skipped'; reason: string }

interface AttachedEmailRef {
  filename?: string | null
  content_type?: string | null
  download_url?: string | null
  size?: number | null
}

/** Attached emails read at once; enough to finish quickly, few enough to be gentle. */
const DOWNLOAD_CONCURRENCY = 5
/** Pages of attachments read at most (100 each): far more than any real email has. */
const MAX_ATTACHMENT_PAGES = 10

/**
 * Every attachment of a received email that is itself an email, up to
 * MAX_FORWARDED_MESSAGES. Throws when Resend can't list them.
 */
async function listAttachedEmails(resend: Resend, emailId: string): Promise<AttachedEmailRef[]> {
  const emails: AttachedEmailRef[] = []
  let after: string | undefined
  for (let page = 0; page < MAX_ATTACHMENT_PAGES; page++) {
    const listed = await resend.emails.receiving.attachments.list(
      after ? { emailId, limit: 100, after } : { emailId, limit: 100 },
    )
    if (listed.error) throw new Error(`${listed.error.name}: ${listed.error.message}`)
    const data = listed.data?.data ?? []
    emails.push(...data.filter(isAttachedEmail))
    const last = data[data.length - 1]
    if (!listed.data?.has_more || !last?.id) break
    after = last.id
  }

  if (emails.length > MAX_FORWARDED_MESSAGES) {
    console.warn(`Email ${emailId} carries ${emails.length} attached emails; reading the first ${MAX_FORWARDED_MESSAGES}`)
  }
  return emails.slice(0, MAX_FORWARDED_MESSAGES)
}

/**
 * Download, parse and store each attached email, a few at a time, storing each
 * one as soon as it is read. `failed` counts downloads that failed and are
 * worth retrying; a message that can't be parsed, or is too big, is skipped.
 */
async function ingestAttachedEmails(
  attachments: AttachedEmailRef[],
): Promise<{ results: IngestResult[]; failed: number }> {
  const results: IngestResult[] = new Array(attachments.length)
  let failed = 0
  let next = 0

  async function worker() {
    while (next < attachments.length) {
      const index = next++
      const attachment = attachments[index]
      const name = attachment.filename ?? `attachment ${index + 1}`

      if (!attachment.download_url?.startsWith('https://')) {
        results[index] = { status: 'skipped', reason: `${name}: no download link` }
        continue
      }
      if ((attachment.size ?? 0) > MAX_ATTACHED_EMAIL_BYTES) {
        console.warn('Skipping attached email over the size limit:', name, attachment.size)
        results[index] = { status: 'skipped', reason: `${name}: too large` }
        continue
      }

      let raw: ArrayBuffer
      try {
        const response = await fetch(attachment.download_url, { signal: AbortSignal.timeout(15000) })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        raw = await response.arrayBuffer()
      } catch (error) {
        console.error('Failed to download attached email', name, error)
        failed++
        results[index] = { status: 'skipped', reason: `${name}: download failed` }
        continue
      }

      let message: ForwardedMessage | null
      try {
        message = raw.byteLength > MAX_ATTACHED_EMAIL_BYTES ? null : await parseAttachedEmail(raw)
      } catch (error) {
        console.error('Failed to parse attached email', name, error)
        message = null
      }
      results[index] = message ? await ingestEmail(message) : { status: 'skipped', reason: `${name}: unreadable or empty` }
    }
  }

  await Promise.all(Array.from({ length: Math.min(DOWNLOAD_CONCURRENCY, attachments.length) }, worker))
  return { results, failed }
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

  // Link to a customer account by the sender's email domain or name
  const accountLink = await resolveAccountLink(contributor)

  // Insert new input record. Two copies of one message stored at the same
  // moment (a bulk forward holding a post twice, or a retry racing the first
  // delivery) collide on the unique content hash: the loser is a duplicate.
  let result: { id: string }[]
  try {
    result = await db.insert(inputs).values({
      rawContent: content,
      source,
      contributor,
      contentHash,
      status: 'unprocessed',
      ...accountLink,
      ...(isLinkedIn && {
        isFeedback: false,
        feedUrl: linkedInUrl ?? null,
        publishedAt: linkedInPost?.publishedAt ?? null,
      }),
    }).returning({ id: inputs.id })
  } catch (error) {
    if (!isUniqueViolation(error)) throw error
    const winner = await db.query.inputs.findFirst({ where: eq(inputs.contentHash, contentHash) })
    return { status: 'duplicate', existingId: winner?.id ?? '' }
  }

  const inputId = result[0].id

  // Fire async structuring — does NOT block webhook response
  getLLMProviderAsync()
    .then((provider) => structureInput(content, source, contributor, provider))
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

/** True for Postgres's unique-violation error, however the driver wraps it. */
function isUniqueViolation(error: unknown): boolean {
  for (let e: unknown = error, depth = 0; e && depth < 5; depth++) {
    if (typeof e === 'object' && (e as { code?: unknown }).code === '23505') return true
    e = (e as { cause?: unknown }).cause
  }
  return false
}
