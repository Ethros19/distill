import crypto from 'crypto'
import { tidyLines } from './forwarded-email'

// ---------------------------------------------------------------------------
// LinkedIn intake helpers
//
// Distill never fetches linkedin.com. LinkedIn's User Agreement bars automated
// access to its pages, and it blocks it in practice, so a scraper would break
// and could put the operator's account at risk. Instead, LinkedIn posts come
// in two ways that need no account, API key or spend:
//
//   1. Pasted posts: the user copies a post's text (and, ideally, its link)
//      from their own browser into Distill.
//   2. Notification emails: the user forwards LinkedIn's own notification
//      emails to Distill's intake address (see docs/linkedin.md).
//
// Everything here is pure string handling, so it is safe to call anywhere.
// ---------------------------------------------------------------------------

export type LinkedInUrlKind = 'post' | 'profile' | 'company' | 'short' | 'other'

export type LinkedInUrnType = 'activity' | 'share' | 'ugcPost'

export interface LinkedInPostRef {
  urnType: LinkedInUrnType
  id: string
  /** Stable link to the post, with tracking parameters removed. */
  canonicalUrl: string
  /** Vanity slug of the author, when the URL carries one (/posts/<slug>_...). */
  authorSlug: string | null
  /** Post time decoded from the id, or null if it can't be decoded sensibly. */
  publishedAt: Date | null
}

/** Sender domains LinkedIn uses for its notification and digest emails. */
const LINKEDIN_EMAIL_DOMAINS = ['linkedin.com', 'e.linkedin.com', 'bounce.linkedin.com']

/** Longest link read as a post or article link. Real ones are a few hundred characters. */
const MAX_LINK_LENGTH = 2048

/** How far into an email body to look for a forwarded "From:" header. */
const FORWARDED_HEADER_SCAN = 20_000

// LinkedIn launched in May 2003; nothing on the platform is older than that.
const LINKEDIN_EPOCH_FLOOR = Date.UTC(2003, 4, 1)

// ---------------------------------------------------------------------------
// URLs
// ---------------------------------------------------------------------------

function parseUrl(raw: string): URL | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  try {
    return new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`)
  } catch {
    return null
  }
}

export function isLinkedInHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '')
  return host === 'linkedin.com' || host.endsWith('.linkedin.com') || host === 'lnkd.in'
}

/** True for any linkedin.com (or lnkd.in) address, whatever page it points at. */
export function isLinkedInUrl(raw: string): boolean {
  const url = parseUrl(raw)
  return url ? isLinkedInHost(url.hostname) : false
}

function normaliseUrnType(raw: string): LinkedInUrnType | null {
  const lower = raw.toLowerCase()
  if (lower === 'activity') return 'activity'
  if (lower === 'share') return 'share'
  if (lower === 'ugcpost') return 'ugcPost'
  return null
}

// /posts/<author-slug>_<words>-activity-<id>-<suffix>
const POSTS_PATH = /^\/posts\/([a-z0-9-]+)_.*?-(activity|share|ugcpost)-(\d{15,25})(?:-[a-z0-9_-]*)?\/?$/i
// urn:li:activity:<id> anywhere in the path (feed/update, embed, comm links)
const URN_IN_PATH = /urn:li:(activity|share|ugcpost):(\d{15,25})/i

/**
 * Parse a link to a single LinkedIn post. Handles the shapes LinkedIn uses:
 *   https://www.linkedin.com/posts/jane-doe_some-words-activity-7270000000000000000-AbCd
 *   https://www.linkedin.com/feed/update/urn:li:activity:7270000000000000000/
 *   https://www.linkedin.com/embed/feed/update/urn:li:share:7270000000000000000
 *   https://www.linkedin.com/comm/feed/update/urn:li:activity:...?... (notification emails)
 * Returns null for anything that isn't a post (profiles, companies, short links).
 */
export function parseLinkedInPostUrl(raw: string): LinkedInPostRef | null {
  if (raw.length > MAX_LINK_LENGTH) return null
  const url = parseUrl(raw)
  if (!url || !isLinkedInHost(url.hostname) || url.hostname.toLowerCase() === 'lnkd.in') {
    return null
  }

  let path: string
  try {
    path = decodeURIComponent(url.pathname)
  } catch {
    path = url.pathname
  }
  // Notification emails route links through /comm/ — the rest of the path is the same.
  path = path.replace(/^\/comm(?=\/)/i, '')

  let urnType: LinkedInUrnType | null = null
  let id: string | null = null
  let authorSlug: string | null = null

  const posts = path.match(POSTS_PATH)
  if (posts) {
    authorSlug = posts[1].toLowerCase()
    urnType = normaliseUrnType(posts[2])
    id = posts[3]
  } else {
    const urn = path.match(URN_IN_PATH)
    if (urn) {
      urnType = normaliseUrnType(urn[1])
      id = urn[2]
    }
  }

  if (!urnType || !id) return null

  return {
    urnType,
    id,
    canonicalUrl: `https://www.linkedin.com/feed/update/urn:li:${urnType}:${id}/`,
    authorSlug,
    publishedAt: dateFromLinkedInId(id),
  }
}

/** Rough classification of a LinkedIn link, used to explain what Distill can take. */
export function classifyLinkedInUrl(raw: string): LinkedInUrlKind | null {
  const url = parseUrl(raw)
  if (!url || !isLinkedInHost(url.hostname)) return null
  if (url.hostname.toLowerCase() === 'lnkd.in') return 'short'
  if (parseLinkedInPostUrl(raw)) return 'post'
  const path = url.pathname.toLowerCase()
  if (/^\/in\/[^/]+/.test(path)) return 'profile'
  if (/^\/(company|school|showcase)\/[^/]+/.test(path)) return 'company'
  return 'other'
}

/** Explain, in plain words, why a LinkedIn link can't be used as a post link. */
export function linkedInUrlError(kind: LinkedInUrlKind | null): string {
  switch (kind) {
    case 'profile':
      return "That's a profile or activity page, not a single post. Distill can't follow a person's activity page, because LinkedIn doesn't allow automated access to it. Open one of their posts, copy its link and text, or forward LinkedIn's notification emails for them to your Distill intake address."
    case 'company':
      return "That's a company page, not a single post. Open one of its posts and copy that post's link and text instead."
    case 'short':
      return 'Short lnkd.in links can\'t be read without visiting LinkedIn. Open the link in your browser and copy the full post address instead.'
    case 'other':
      return "That LinkedIn link doesn't point at a single post. Use the post's own link (… → Copy link to post)."
    default:
      return 'That is not a LinkedIn post link.'
  }
}

/**
 * LinkedIn post ids are time-ordered: the top 41 bits of the 64-bit id are the
 * creation time in Unix milliseconds. Decoding it gives a post date without
 * fetching anything. Returns null when the result isn't a plausible date.
 */
export function dateFromLinkedInId(id: string, now: Date = new Date()): Date | null {
  if (!/^\d{15,25}$/.test(id)) return null
  let ms: number
  try {
    ms = Number(BigInt(id) >> BigInt(22))
  } catch {
    return null
  }
  if (!Number.isFinite(ms)) return null
  if (ms < LINKEDIN_EPOCH_FLOOR || ms > now.getTime() + 24 * 60 * 60 * 1000) return null
  return new Date(ms)
}

/**
 * Turn a vanity slug into a readable name: "jane-doe-3b54a0b" -> "Jane Doe".
 * A best guess only; an author name the user types always wins.
 */
export function nameFromSlug(slug: string | null | undefined): string | null {
  if (!slug) return null
  const parts = slug.toLowerCase().split('-').filter(Boolean)
  // LinkedIn appends a short id (e.g. "3b54a0b", "12345") to taken vanity names.
  while (parts.length > 1 && /\d/.test(parts[parts.length - 1])) parts.pop()
  const words = parts.filter((p) => /^[a-z]+$/.test(p))
  if (words.length === 0) return null
  return words.map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')
}

/** Find every distinct LinkedIn post linked from a block of text (e.g. an email body). */
export function extractLinkedInPostRefs(text: string): LinkedInPostRef[] {
  const matches = text.match(/https?:\/\/[a-z0-9.-]*linkedin\.com\/[^\s"'<>)\]]+/gi) ?? []
  const seen = new Set<string>()
  const refs: LinkedInPostRef[] = []
  for (const match of matches) {
    const ref = parseLinkedInPostUrl(match.replace(/&amp;/g, '&'))
    if (!ref || seen.has(ref.canonicalUrl)) continue
    seen.add(ref.canonicalUrl)
    refs.push(ref)
  }
  return refs
}

const ARTICLE_PATH = /^\/(?:comm\/)?pulse\/([a-z0-9%-]+)\/?$/i

/**
 * Canonical link for a LinkedIn article (what newsletters link to), e.g.
 * /comm/pulse/<slug>?lipi=... becomes https://www.linkedin.com/pulse/<slug>/.
 */
export function parseLinkedInArticleUrl(raw: string): string | null {
  if (raw.length > MAX_LINK_LENGTH) return null
  const url = parseUrl(raw)
  if (!url || !isLinkedInHost(url.hostname) || url.hostname.toLowerCase() === 'lnkd.in') return null
  const match = url.pathname.match(ARTICLE_PATH)
  return match ? `https://www.linkedin.com/pulse/${match[1].toLowerCase()}/` : null
}

/** Every distinct LinkedIn article linked from a block of text. */
export function extractLinkedInArticleUrls(text: string): string[] {
  const matches = text.match(/https?:\/\/[a-z0-9.-]*linkedin\.com\/[^\s"'<>)\]]+/gi) ?? []
  const urls = new Set<string>()
  for (const match of matches) {
    const url = parseLinkedInArticleUrl(match.replace(/&amp;/g, '&'))
    if (url) urls.add(url)
  }
  return [...urls]
}

/** Dedup key for an article: its canonical link, whatever the email around it says. */
export function linkedInArticleContentHash(canonicalUrl: string): string {
  return crypto.createHash('sha256').update(`linkedin:article:${canonicalUrl}`).digest('hex')
}

// ---------------------------------------------------------------------------
// Post text
// ---------------------------------------------------------------------------

// Bits of LinkedIn's interface that come along when a post is copied from the
// page. Only stripped from the start and end, so the post itself is untouched.
const UI_NOISE_LINES = [
  /^(like|comment|repost|send|share|follow|\+\s*follow|following|connect|message)$/i,
  /^(see translation|see more|show more|…\s*more|\.\.\.\s*more|…see more)$/i,
  /^\d[\d,.]*\s*[km]?\s*(reactions?|comments?|reposts?|likes?|shares?|impressions?)$/i,
  /^(reactions?|comments?)$/i,
  /^\d+\s*(s|m|h|d|w|mo|y|yr)\s*(•.*)?$/i, // "3d •", "1w • Edited •"
  /^(edited|promoted|•)$/i,
  /^[•·\s]+$/,
]

function isNoiseLine(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed) return true
  return UI_NOISE_LINES.some((re) => re.test(trimmed))
}

/** Tidy text copied from a LinkedIn post: drop interface chrome at either end. */
export function cleanLinkedInPostText(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  let start = 0
  let end = lines.length
  while (start < end && isNoiseLine(lines[start])) start++
  while (end > start && isNoiseLine(lines[end - 1])) end--

  const result = tidyLines(lines.slice(start, end).join('\n'))
  // A post cut short when copied ends "…see more": keep the ellipsis only.
  // Only the tail is searched, so a long post costs nothing extra.
  const tailStart = Math.max(0, result.length - 64)
  const cut = result.slice(tailStart).match(/(?:…|\.\.\.)\s*(?:see more|more)$/i)
  if (!cut || cut.index === undefined) return result
  return `${result.slice(0, tailStart + cut.index).trimEnd()}…`
}

/** The raw content Distill stores for a LinkedIn post. */
export function buildLinkedInPostContent(post: {
  text: string
  author?: string | null
  url?: string | null
}): string {
  const header = [
    post.author ? `LinkedIn post by ${post.author}` : 'LinkedIn post',
    post.url ? `Source: ${post.url}` : null,
  ]
    .filter(Boolean)
    .join('\n')
  return `${header}\n\n${post.text.trim()}`
}

/**
 * Dedup key. A post with a known id hashes on the id, so the same post pasted
 * twice, or pasted after it arrived by email, is only stored once.
 */
export function linkedInContentHash(ref: LinkedInPostRef | null, content: string): string {
  const key = ref ? `linkedin:${ref.urnType}:${ref.id}` : content
  return crypto.createHash('sha256').update(key).digest('hex')
}

// ---------------------------------------------------------------------------
// Notification emails
// ---------------------------------------------------------------------------

/** The address in "Name <addr>" or a bare "addr", lowercased; null if there is none. */
function emailAddress(raw: string): string | null {
  const text = raw.slice(0, 500)
  const bracketed = text.match(/<([^<>\s@]+@[^<>\s@]+)>/)
  const address = bracketed ? bracketed[1] : text.match(/[^\s<>"'(),;:@]+@[a-z0-9.-]+/i)?.[0]
  return address ? address.toLowerCase().replace(/\.$/, '') : null
}

function isLinkedInDomain(domain: string): boolean {
  return LINKEDIN_EMAIL_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`))
}

/**
 * True for LinkedIn's own automated senders (notifications-noreply@,
 * newsletters-noreply@, anything on its mailing subdomains), and false for a
 * person who works at LinkedIn and writes from their own linkedin.com address.
 */
function isLinkedInAutomatedSender(raw: string): boolean {
  const address = emailAddress(raw)
  if (!address) return false
  const at = address.lastIndexOf('@')
  const local = address.slice(0, at)
  const domain = address.slice(at + 1)
  if (!isLinkedInDomain(domain)) return false
  return domain !== 'linkedin.com' || /no-?reply/.test(local)
}

/**
 * The value of the first "From:" line in a forwarded message's quoted header
 * (Gmail, Outlook and Apple Mail all write one), e.g. "LinkedIn
 * <notifications-noreply@linkedin.com>". Looks line by line through the start
 * of the body only, so a huge body costs nothing extra.
 */
function forwardedFromLine(body: string): string | null {
  const head = body.length > FORWARDED_HEADER_SCAN ? body.slice(0, FORWARDED_HEADER_SCAN) : body
  for (const rawLine of head.split('\n')) {
    let line = rawLine.trimStart()
    if (line.startsWith('>')) line = line.slice(1).trimStart()
    const match = line.match(/^\*?From:\*?[ \t]*(.+)$/i)
    if (match) return match[1].slice(0, 500).trim()
  }
  return null
}

/**
 * True when an email is a LinkedIn notification, either sent straight from
 * LinkedIn or forwarded on by the user (the forwarded header names LinkedIn).
 */
export function isLinkedInNotificationEmail(email: { from: string; body: string }): boolean {
  if (isLinkedInAutomatedSender(email.from)) return true
  const forwardedFrom = forwardedFromLine(email.body)
  return forwardedFrom !== null && isLinkedInAutomatedSender(forwardedFrom)
}

/**
 * The person behind a LinkedIn email, from a sender like
 * "Alex Wang via LinkedIn <newsletters-noreply@linkedin.com>", whether in the
 * email's own From or in the header of a forwarded copy. Null for LinkedIn's
 * own senders ("LinkedIn <...>").
 */
export function linkedInSenderName(email: { from: string; body: string }): string | null {
  const candidates = [email.from.slice(0, 500)]
  const forwardedFrom = forwardedFromLine(email.body)
  if (forwardedFrom) candidates.push(forwardedFrom)
  for (const candidate of candidates) {
    const match = candidate.match(/^\s*"?([^"<]+?)\s+via\s+LinkedIn"?\s*</i)
    if (match) {
      const name = match[1].trim()
      if (name && name.length <= 100) return name
    }
  }
  return null
}

// Lines that start LinkedIn's email footer. Everything from the first one on
// is boilerplate (unsubscribe links, legal address, "this email was intended for").
const EMAIL_FOOTER_MARKERS = [
  /^this email was intended for/i,
  /^you are receiving (linkedin )?notification emails/i,
  /^you're receiving (these|this|linkedin)/i,
  /^unsubscribe\b/i,
  /^learn why we included this/i,
  /^help:\s*https?:/i,
  /^©\s*\d{4}\s*linkedin/i,
  /^linkedin corporation/i,
  /^linkedin and the linkedin logo are registered trademarks/i,
]

// Whole lines of LinkedIn's email header (navigation, image captions) that
// carry nothing about the post. Matched exactly, so post text is never cut.
const EMAIL_CHROME_LINES = [
  /^linkedin$/i,
  /^(home|messaging|my network|jobs)$/i,
  /^notifications(, \d+\+? new notifications?)?$/i,
  /^(newsletter cover image|author image|profile image)$/i,
]

function isEmailChromeLine(line: string): boolean {
  // Judge the line without any link LinkedIn hung on it ("Messaging <https://...>").
  const trimmed = line.replace(/<\s*https?:\/\/[^>]*>/gi, '').trim()
  // Preheader padding: invisible joiners and spaces LinkedIn adds after the preview text.
  if (trimmed && /^[\s\u034f\u200b-\u200d\u2060\ufeff\u00a0\u00ad]+$/.test(trimmed)) return true
  return EMAIL_CHROME_LINES.some((re) => re.test(trimmed))
}

// Stands in for a link removed from an email body until its brackets are gone.
const REMOVED_LINK = '\uE000'

/**
 * Strip LinkedIn's footer and bare tracking links from a notification email so
 * the structurer sees the post, not the boilerplate. Post links are kept in
 * their canonical form so the evidence still points at the post.
 */
export function cleanLinkedInEmailBody(body: string): string {
  const lines = body.replace(/\r\n?/g, '\n').replace(/\uE000/g, '').split('\n')
  const footerAt = lines.findIndex((line) =>
    EMAIL_FOOTER_MARKERS.some((re) => re.test(line.trim())),
  )
  const kept = footerAt >= 0 ? lines.slice(0, footerAt) : lines

  // Each post or article link is kept once, in canonical form; LinkedIn repeats
  // the same link on the title, the image and every "Read on LinkedIn" button.
  const seen = new Set<string>()
  const cleaned = kept
    .filter((line) => !isEmailChromeLine(line))
    .join('\n')
    .replace(/https?:\/\/[a-z0-9.-]*linkedin\.com\/[^\s"'<>)\]]+/gi, (link) => {
      const clean = link.replace(/&amp;/g, '&')
      const canonical = parseLinkedInPostUrl(clean)?.canonicalUrl ?? parseLinkedInArticleUrl(clean)
      if (!canonical || seen.has(canonical)) return REMOVED_LINK
      seen.add(canonical)
      return canonical
    })
    // Drop the brackets a removed link sat in, then the marker itself;
    // brackets that were in the post text stay.
    .replace(/[<(\[]\uE000[>)\]]/g, '')
    .replace(/\uE000/g, '')
  return tidyLines(cleaned)
}
