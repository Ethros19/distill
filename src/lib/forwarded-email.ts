// Mail apps forward several messages at once as .eml attachments (Fastmail's
// bulk forward, Gmail's "Forward as attachment"). The outer email is then
// empty and the real messages are inside. These helpers unpack them so each
// one becomes its own input.
//
// Everything here reads mail from outside, so it is written to run in linear
// time: no regex that can backtrack across the whole message.

import PostalMime from 'postal-mime'

export interface ForwardedMessage {
  /** "Name <address>", or just the address. */
  from: string
  subject: string
  body: string
}

/** Most messages unpacked from one email. Anything past this is skipped and logged. */
export const MAX_FORWARDED_MESSAGES = 50

/** Largest attached email read, in bytes. Bigger ones are skipped and logged. */
export const MAX_ATTACHED_EMAIL_BYTES = 5 * 1024 * 1024

/** Longest HTML body converted to text; the rest is dropped. */
export const MAX_HTML_LENGTH = 512 * 1024

// Elements whose content is never readable text.
const SKIPPED_ELEMENTS = new Set(['script', 'style', 'head', 'title'])
// Closing tags that end a line.
const BLOCK_ELEMENTS = new Set(['p', 'div', 'tr', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'blockquote'])

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
}

/** Decode the common HTML entities in one pass, so "&amp;lt;" stays "&lt;". */
export function decodeEntities(text: string): string {
  return text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,6}));/gi, (entity, dec, hex, name) => {
    if (name) return NAMED_ENTITIES[name.toLowerCase()] ?? entity
    const code = dec ? parseInt(dec, 10) : parseInt(hex, 16)
    if (code === 0 || code > 0x10ffff) return entity
    return String.fromCodePoint(code)
  })
}

/** Trim the end of every line and squeeze runs of blank lines to one. */
export function tidyLines(text: string): string {
  return text
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Index just past the "</name ...>" that closes an element, or -1 if it never closes. */
function indexAfterClosingTag(html: string, name: string, from: number): number {
  let at = from
  for (;;) {
    const open = html.indexOf('</', at)
    if (open < 0) return -1
    const candidate = html.slice(open + 2, open + 2 + name.length)
    const next = html.charAt(open + 2 + name.length)
    if (candidate.toLowerCase() === name && !/[a-z0-9]/i.test(next)) {
      const close = html.indexOf('>', open)
      return close < 0 ? -1 : close + 1
    }
    at = open + 2
  }
}

function hrefOf(tag: string): string | null {
  const match = tag.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i)
  const href = match ? (match[1] ?? match[2] ?? match[3]).trim() : ''
  return href ? decodeEntities(href) : null
}

/**
 * Plain text from an HTML email body: block tags become line breaks, links
 * become "text <url>", and the rest of the markup is dropped. One pass over the
 * HTML, capped at MAX_HTML_LENGTH.
 */
export function htmlToText(input: string): string {
  const html = input.length > MAX_HTML_LENGTH ? input.slice(0, MAX_HTML_LENGTH) : input
  const parts: string[] = []
  let href: string | null = null
  let i = 0

  while (i < html.length) {
    const lt = html.indexOf('<', i)
    if (lt < 0) {
      parts.push(decodeEntities(html.slice(i)))
      break
    }
    parts.push(decodeEntities(html.slice(i, lt)))

    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4)
      if (end < 0) break
      i = end + 3
      continue
    }

    const gt = html.indexOf('>', lt + 1)
    if (gt < 0) break // an unclosed tag: nothing readable follows
    const tag = html.slice(lt + 1, gt)
    i = gt + 1

    const match = tag.match(/^(\/?)([a-z][a-z0-9]*)/i)
    if (!match) continue // doctype, processing instruction or stray "<"
    const closing = match[1] === '/'
    const name = match[2].toLowerCase()

    if (!closing && SKIPPED_ELEMENTS.has(name) && !tag.endsWith('/')) {
      const after = indexAfterClosingTag(html, name, i)
      if (after >= 0) i = after
      else if (name !== 'head') break // a script or style never closed: the rest is code
      continue
    }

    if (name === 'br') parts.push('\n')
    else if (name === 'a') {
      if (!closing) href = hrefOf(tag)
      else if (href) {
        parts.push(` <${href}>`)
        href = null
      }
    } else if (closing && BLOCK_ELEMENTS.has(name)) parts.push('\n')
  }

  return tidyLines(parts.join('').replace(/\r\n?/g, '\n'))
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
