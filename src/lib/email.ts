import { Resend } from 'resend'
import { appUrl } from './app-url'
import { UNSUBSCRIBE } from './digest'
import { editionsFor, type Edition } from './editions'
import { getEmailConfig } from './integration-config'
import { listSubscribers } from './subscribers'
import type { Letter } from './weekly-email'

export interface SendDigestOptions {
  /** Internal: calls, customers and all */
  signals: Letter
  /** For anyone. Null when there isn't one this week. */
  newsletter: Letter | null
  /** Address for links when the app doesn't know its own */
  origin: string
}

export interface SendResult {
  sent: boolean
  /** Everyone it went to. Someone who gets both emails is here twice. */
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
function named(from: string, name?: string): string {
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
          html: letter.html.replaceAll(UNSUBSCRIBE, () => unsubscribe?.page ?? `${base}/unsubscribe`),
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

/** Send each person on the list the weekly email, or emails, chosen for them */
export async function sendDigestEmail(options: SendDigestOptions): Promise<SendResult> {
  const base = appUrl() ?? options.origin
  const link = (id: string, edition: Edition) => ({
    page: `${base}/unsubscribe?id=${id}&edition=${edition}`,
    oneClick: `${base}/api/unsubscribe?id=${id}&edition=${edition}`,
  })
  try {
    const everyone = await listSubscribers()
    const emails = everyone
      .filter((person) => person.active)
      .flatMap(({ id, email, edition }) =>
        editionsFor(edition).flatMap((e) => {
          const letter = options[e]
          return letter ? [{ to: email, letter, unsubscribe: link(id, e) }] : []
        }),
      )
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
