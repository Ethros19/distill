import { Resend } from 'resend'
import { getEmailConfig } from './integration-config'

/**
 * Format a date range for the email subject (e.g. "Mar 17 - Mar 24").
 */
function formatSubjectDateRange(start: Date, end: Date): string {
  const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }
  return `${start.toLocaleDateString('en-US', opts)} - ${end.toLocaleDateString('en-US', opts)}`
}

export interface SendDigestOptions {
  html: string
  periodStart: Date
  periodEnd: Date
  signalCount: number
}

export interface SendDigestResult {
  sent: boolean
  recipients: string[]
  /** Why it wasn't sent, when recipients are set */
  error?: string
}

/**
 * Send the digest via Resend. Never throws: a failed email returns sent: false
 * with the reason. The digest itself stays in the database only.
 */
export async function sendDigestEmail(options: SendDigestOptions): Promise<SendDigestResult> {
  const { apiKey, from, recipients } = await getEmailConfig()
  if (recipients.length === 0) return { sent: false, recipients: [] }

  const fail = (error: string): SendDigestResult => {
    console.error('Digest email not sent:', error)
    return { sent: false, recipients, error }
  }
  if (!apiKey) return fail('No Resend API key is set')
  if (!from) return fail('No sender address is set. Add one on the Integrations page')

  const dateRange = formatSubjectDateRange(options.periodStart, options.periodEnd)
  try {
    // Resend reports a refused email in the reply rather than by throwing
    const { error } = await new Resend(apiKey).emails.send({
      from,
      to: recipients,
      subject: `Distill Weekly Digest — ${options.signalCount} signals (${dateRange})`,
      html: options.html,
    })
    return error ? fail(error.message) : { sent: true, recipients }
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'Unknown error')
  }
}
