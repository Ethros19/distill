import { Resend } from 'resend'
import { appUrl } from './app-url'
import { FIRST_NAME, NO_NAME, UNSUBSCRIBE, esc } from './digest'
import { getEmailConfig } from './integration-config'
import { listSubscribers } from './subscribers'
import type { Letter } from './weekly-email'

export interface SendDigestOptions {
  /** Internal: calls, customers and all. The newsletter is never sent from here: see lib/newsletter.ts. */
  signals: Letter
  /** Address for links when the app doesn't know its own */
  origin: string
}

export interface SendResult {
  sent: boolean
  /** Everyone it went to, once for each email */
  recipients: string[]
  /** Why some or all of it wasn't sent */
  error?: string
}

interface Outgoing {
  to: string
  letter: Letter
  /** This person's own link to stop this email. Missing for a test. */
  unsubscribe?: { page: string; oneClick: string }
}

/** Resend's limit for one batch */
const BATCH = 100

/** The configured address under another name */
export function named(from: string, name?: string): string {
  const clean = name?.replace(/["<>\\\r\n]/g, '').trim()
  return clean ? `"${clean}" <${from.match(/<([^>]+)>/)?.[1] ?? from}>` : from
}

/** Each email goes out as its own copy, so addresses stay private. Never throws: a failure is in the result. */
async function deliver(emails: Outgoing[], base: string): Promise<SendResult> {
  const recipients: string[] = []
  const errors: string[] = []
  if (emails.length === 0) return { sent: false, recipients }
  try {
    const { apiKey, from } = await getEmailConfig()
    if (!apiKey) throw new Error('No Resend API key is set')
    if (!from) throw new Error('No sender address is set. Add one on the Integrations page')
    const resend = new Resend(apiKey)

    for (let i = 0; i < emails.length; i += BATCH) {
      const group = emails.slice(i, i + BATCH)
      // Permissive: one bad address doesn't stop the others
      const { data, error } = await resend.batch.send(
        group.map(({ to, letter, unsubscribe }) => ({
          from: named(from, letter.fromName),
          to,
          subject: letter.subject,
          html: letter.html.replaceAll(FIRST_NAME, NO_NAME).replaceAll(UNSUBSCRIBE, () => unsubscribe?.page ?? `${base}/unsubscribe`),
          ...(letter.replyTo ? { replyTo: letter.replyTo } : {}),
          ...(unsubscribe
            ? { headers: { 'List-Unsubscribe': `<${unsubscribe.oneClick}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } }
            : {}),
        })),
        { batchValidation: 'permissive' },
      )
      // Resend reports a refused email in the reply rather than by throwing
      if (error) {
        errors.push(error.message)
        continue
      }
      const refused = new Map((data.errors ?? []).map((e) => [e.index, e.message]))
      group.forEach(({ to }, n) => {
        const reason = refused.get(n)
        if (reason) errors.push(`${to}: ${reason}`)
        else recipients.push(to)
      })
    }
  } catch (error) {
    errors.push(error instanceof Error ? error.message : 'Unknown error')
  }
  if (errors.length === 0) return { sent: true, recipients }
  const error = errors.join('; ')
  console.error('Weekly email not fully sent:', error)
  return { sent: recipients.length > 0, recipients, error }
}

/** Send Signals to everyone who has it on */
export async function sendDigestEmail({ signals, origin }: SendDigestOptions): Promise<SendResult> {
  const base = appUrl() ?? origin
  try {
    const everyone = await listSubscribers()
    const emails = everyone
      .filter((person) => person.active)
      .map(({ id, email }) => ({
        to: email,
        letter: signals,
        unsubscribe: { page: `${base}/unsubscribe?id=${id}&edition=signals`, oneClick: `${base}/api/unsubscribe?id=${id}&edition=signals` },
      }))
    return await deliver(emails, base)
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Unknown error'
    console.error('Weekly email not sent:', reason)
    return { sent: false, recipients: [], error: reason }
  }
}

/** The same emails marked as a test, to these addresses only */
export async function sendTestEmail(letters: Letter[], to: string[], base: string): Promise<SendResult> {
  const tests = letters.map((letter) => ({ ...letter, subject: `[Test] ${letter.subject}` }))
  return deliver(to.flatMap((address) => tests.map((letter) => ({ to: address, letter }))), base)
}

/** A short note with one link, such as to the people who run this */
export async function sendNotice(to: string[], notice: { subject: string; lines: string[]; link: string; label: string; fromName?: string; replyTo?: string }): Promise<SendResult> {
  const html = `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#222222;">${notice.lines.map((line) => `<p>${esc(line)}</p>`).join('')}<p><a href="${esc(notice.link)}">${esc(notice.label)}</a></p></div>`
  return deliver(to.map((address) => ({ to: address, letter: { subject: notice.subject, html, fromName: notice.fromName, replyTo: notice.replyTo } })), notice.link)
}
