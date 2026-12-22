import { Resend } from 'resend'
import { appUrl } from './app-url'
import { getEmailConfig } from './integration-config'
import { listSubscribers } from './subscribers'

/**
 * Format a date range for the email subject (e.g. "Mar 17 - Mar 24").
 */
function formatSubjectDateRange(start: Date, end: Date): string {
  const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }
  return `${start.toLocaleDateString('en-US', opts)} - ${end.toLocaleDateString('en-US', opts)}`
}

interface Edition {
  subject: string
  html: string
  /** Shown as the sender in place of Distill */
  fromName?: string
}

export interface SendDigestOptions {
  /** Internal: calls, customers and all */
  signals: Edition
  /** For anyone. Null when there isn't one this week. */
  newsletter: Edition | null
  periodStart: Date
  periodEnd: Date
  /** Address for links when the app doesn't know its own */
  origin: string
}

export interface SendDigestResult {
  sent: boolean
  /** Everyone it went to */
  recipients: string[]
  /** Why some or all of it wasn't sent */
  error?: string
}

/** Resend's limit for one batch */
const BATCH = 100

/** The configured address under another name */
function named(from: string, name?: string): string {
  const clean = name?.replace(/["<>\\\r\n]/g, '').trim()
  return clean ? `"${clean}" <${from.match(/<([^>]+)>/)?.[1] ?? from}>` : from
}

function withFooter(html: string, link: string): string {
  const footer = `<p style="color:#666;font-size:12px"><a href="${link}" style="color:#666">Unsubscribe</a> from this weekly email.</p>`
  return html.includes('</body>') ? html.replace('</body>', () => `${footer}\n</body>`) : html + footer
}

/**
 * Send each person who gets the weekly email the version chosen for them, as
 * their own copy so addresses stay private and the unsubscribe link is theirs.
 * Never throws: a failure is reported in the result.
 */
export async function sendDigestEmail(options: SendDigestOptions): Promise<SendDigestResult> {
  const recipients: string[] = []
  const errors: string[] = []
  try {
    const [{ apiKey, from }, everyone] = await Promise.all([getEmailConfig(), listSubscribers()])
    // Anything but an explicit 'signals' gets the version that is safe to share
    const letters = everyone.flatMap(({ id, email, edition, active }) => {
      const letter = edition === 'signals' ? options.signals : options.newsletter
      return active && letter ? [{ id, email, letter }] : []
    })
    if (letters.length === 0) return { sent: false, recipients }
    if (!apiKey) throw new Error('No Resend API key is set')
    if (!from) throw new Error('No sender address is set. Add one on the Integrations page')

    const resend = new Resend(apiKey)
    const base = appUrl() ?? options.origin
    const dateRange = formatSubjectDateRange(options.periodStart, options.periodEnd)

    for (let i = 0; i < letters.length; i += BATCH) {
      const group = letters.slice(i, i + BATCH)
      // Permissive: one bad address doesn't stop the others
      const { data, error } = await resend.batch.send(
        group.map(({ id, email, letter }) => ({
          from: named(from, letter.fromName),
          to: email,
          subject: `${letter.subject} (${dateRange})`,
          html: withFooter(letter.html, `${base}/unsubscribe?id=${id}`),
          headers: {
            'List-Unsubscribe': `<${base}/api/unsubscribe?id=${id}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
          },
        })),
        { batchValidation: 'permissive' },
      )
      // Resend reports a refused email in the reply rather than by throwing
      if (error) {
        errors.push(error.message)
        continue
      }
      const refused = new Map((data.errors ?? []).map((e) => [e.index, e.message]))
      group.forEach(({ email }, n) => {
        const reason = refused.get(n)
        if (reason) errors.push(`${email}: ${reason}`)
        else recipients.push(email)
      })
    }
  } catch (error) {
    errors.push(error instanceof Error ? error.message : 'Unknown error')
  }
  if (errors.length === 0) return { sent: true, recipients }
  const error = errors.join('; ')
  console.error('Digest email not fully sent:', error)
  return { sent: recipients.length > 0, recipients, error }
}
