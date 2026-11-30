// Mail apps forward several messages at once as .eml attachments (Fastmail's
// bulk forward, Gmail's "Forward as attachment"). The outer email is then
// empty and the real messages are inside. These helpers unpack them so each
// one becomes its own input.

import PostalMime from 'postal-mime'

export interface ForwardedMessage {
  /** "Name <address>", or just the address. */
  from: string
  subject: string
  body: string
}

/** Most messages unpacked from one email. Anything past this is skipped and logged. */
export const MAX_FORWARDED_MESSAGES = 50

/** Plain text from an HTML email body: block tags become line breaks, the rest is dropped. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head|title)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6]|table|blockquote)>/gi, '\n')
    // Mark links so stripping tags below doesn't take them too.
    .replace(/<a\s[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, '$2 \u0001$1\u0002')
    .replace(/<[^>]+>/g, '')
    .replace(/\u0001/g, '<')
    .replace(/\u0002/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** The readable body of an email, preferring its text part. */
export function emailBodyText(email: { text?: string | null; html?: string | null }): string {
  const text = email.text?.trim()
  if (text) return text
  return email.html ? htmlToText(email.html) : ''
}

/** True for an attachment that is itself an email. */
export function isAttachedEmail(attachment: { content_type?: string | null; filename?: string | null }): boolean {
  return (
    attachment.content_type?.toLowerCase().split(';')[0].trim() === 'message/rfc822' ||
    /\.eml$/i.test(attachment.filename ?? '')
  )
}

function formatAddress(address: { name?: string; address?: string } | undefined): string {
  if (!address?.address) return address?.name ?? ''
  return address.name ? `${address.name} <${address.address}>` : address.address
}

/** Parse one attached .eml into a sender, subject and readable body. Null if it holds nothing. */
export async function parseAttachedEmail(raw: string | ArrayBuffer | Uint8Array): Promise<ForwardedMessage | null> {
  const parsed = await PostalMime.parse(raw)
  const body = emailBodyText(parsed)
  const subject = parsed.subject?.trim() ?? ''
  if (!body && !subject) return null
  return { from: formatAddress(parsed.from), subject, body }
}
