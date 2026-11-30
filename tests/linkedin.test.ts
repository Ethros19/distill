import { describe, it, expect } from 'vitest'
import {
  buildLinkedInPostContent,
  classifyLinkedInUrl,
  cleanLinkedInEmailBody,
  cleanLinkedInPostText,
  dateFromLinkedInId,
  extractLinkedInPostRefs,
  isLinkedInNotificationEmail,
  isLinkedInUrl,
  linkedInContentHash,
  linkedInUrlError,
  nameFromSlug,
  parseLinkedInPostUrl,
} from '@/lib/linkedin'

// A post id built the way LinkedIn builds them: creation time in the top bits.
const POSTED_AT = Date.UTC(2026, 10, 20, 9, 30, 0)
const ID = ((BigInt(POSTED_AT) << BigInt(22)) + BigInt(987654)).toString()
const CANONICAL = `https://www.linkedin.com/feed/update/urn:li:activity:${ID}/`

describe('parseLinkedInPostUrl', () => {
  it('parses a /posts/ share link and strips tracking parameters', () => {
    const ref = parseLinkedInPostUrl(
      `https://www.linkedin.com/posts/jane-doe-3b54a0b_events-budgets-activity-${ID}-AbCd?utm_source=share&utm_medium=member_desktop&rcm=XYZ`,
    )
    expect(ref).toEqual({
      urnType: 'activity',
      id: ID,
      canonicalUrl: CANONICAL,
      authorSlug: 'jane-doe-3b54a0b',
      publishedAt: new Date(POSTED_AT),
    })
  })

  it('parses feed/update URNs, plain and URL-encoded', () => {
    expect(parseLinkedInPostUrl(`https://www.linkedin.com/feed/update/urn:li:activity:${ID}/`)?.canonicalUrl).toBe(CANONICAL)
    expect(parseLinkedInPostUrl(`https://www.linkedin.com/feed/update/urn%3Ali%3Aactivity%3A${ID}`)?.canonicalUrl).toBe(CANONICAL)
  })

  it('parses share and ugcPost URNs and embed links', () => {
    expect(parseLinkedInPostUrl(`https://www.linkedin.com/embed/feed/update/urn:li:share:${ID}`)?.urnType).toBe('share')
    const ugc = parseLinkedInPostUrl(`https://www.linkedin.com/feed/update/urn:li:ugcPost:${ID}/`)
    expect(ugc?.urnType).toBe('ugcPost')
    expect(ugc?.canonicalUrl).toBe(`https://www.linkedin.com/feed/update/urn:li:ugcPost:${ID}/`)
  })

  it('parses the /comm/ links LinkedIn uses in notification emails', () => {
    const ref = parseLinkedInPostUrl(
      `https://www.linkedin.com/comm/feed/update/urn:li:activity:${ID}?midToken=AQ&trk=eml-email_notification`,
    )
    expect(ref?.canonicalUrl).toBe(CANONICAL)
  })

  it('accepts country subdomains and links without a scheme', () => {
    expect(parseLinkedInPostUrl(`uk.linkedin.com/feed/update/urn:li:activity:${ID}`)?.id).toBe(ID)
  })

  it('returns null for profiles, activity pages, companies, short links and other sites', () => {
    expect(parseLinkedInPostUrl('https://www.linkedin.com/in/jane-doe-3b54a0b/recent-activity/all/')).toBeNull()
    expect(parseLinkedInPostUrl('https://www.linkedin.com/company/acme/')).toBeNull()
    expect(parseLinkedInPostUrl('https://lnkd.in/abc123')).toBeNull()
    expect(parseLinkedInPostUrl(`https://example.com/feed/update/urn:li:activity:${ID}`)).toBeNull()
    expect(parseLinkedInPostUrl(`https://linkedin.com.evil.example/feed/update/urn:li:activity:${ID}`)).toBeNull()
    expect(parseLinkedInPostUrl('not a url')).toBeNull()
  })
})

describe('classifyLinkedInUrl / isLinkedInUrl', () => {
  it('sorts LinkedIn links by what they point at', () => {
    expect(classifyLinkedInUrl(CANONICAL)).toBe('post')
    expect(classifyLinkedInUrl('https://www.linkedin.com/in/jane-doe-3b54a0b/recent-activity/all/')).toBe('profile')
    expect(classifyLinkedInUrl('https://www.linkedin.com/company/acme/posts/')).toBe('company')
    expect(classifyLinkedInUrl('https://lnkd.in/abc123')).toBe('short')
    expect(classifyLinkedInUrl('https://www.linkedin.com/jobs/view/123')).toBe('other')
    expect(classifyLinkedInUrl('https://example.com/post')).toBeNull()
  })

  it('recognises LinkedIn hosts only', () => {
    expect(isLinkedInUrl('https://www.linkedin.com/in/x')).toBe(true)
    expect(isLinkedInUrl('https://LinkedIn.com/')).toBe(true)
    expect(isLinkedInUrl('https://notlinkedin.com/')).toBe(false)
  })

  it('explains why a profile link cannot be followed', () => {
    expect(linkedInUrlError('profile')).toMatch(/can't follow a person's activity page/)
    expect(linkedInUrlError('profile')).toMatch(/notification emails/)
  })
})

describe('dateFromLinkedInId', () => {
  it('decodes the creation time from the id', () => {
    expect(dateFromLinkedInId(ID)?.toISOString()).toBe(new Date(POSTED_AT).toISOString())
  })

  it('rejects ids that decode to implausible dates', () => {
    expect(dateFromLinkedInId('100000000000000000')).toBeNull() // before LinkedIn existed
    const future = ((BigInt(Date.UTC(2040, 0, 1)) << BigInt(22))).toString()
    expect(dateFromLinkedInId(future, new Date(POSTED_AT))).toBeNull()
    expect(dateFromLinkedInId('abc')).toBeNull()
  })
})

describe('nameFromSlug', () => {
  it('turns a vanity slug into a name and drops the id suffix', () => {
    expect(nameFromSlug('jane-doe-3b54a0b')).toBe('Jane Doe')
    expect(nameFromSlug('jane-doe')).toBe('Jane Doe')
    expect(nameFromSlug('jdoe-12345')).toBe('Jdoe')
    expect(nameFromSlug(null)).toBeNull()
    expect(nameFromSlug('123')).toBeNull()
  })
})

describe('cleanLinkedInPostText', () => {
  it('strips interface chrome copied with the post but keeps the post intact', () => {
    const copied = [
      'Jane Doe',
      '• 2nd',
      '3d • Edited •',
      '',
      'Budgets eat a third of every producer\'s week.',
      '',
      'Like: we still email spreadsheets around.',
      '…see more',
      '128 reactions',
      '14 comments',
      'Like',
      'Comment',
      'Repost',
      'Send',
    ].join('\n')
    const cleaned = cleanLinkedInPostText(copied)
    expect(cleaned).toContain("Budgets eat a third of every producer's week.")
    expect(cleaned).toContain('Like: we still email spreadsheets around.')
    expect(cleaned).not.toMatch(/reactions|Repost|see more/)
  })

  it('returns an empty string for chrome only', () => {
    expect(cleanLinkedInPostText('Like\nComment\n\n')).toBe('')
  })
})

describe('buildLinkedInPostContent / linkedInContentHash', () => {
  it('labels the post with its author and link', () => {
    expect(buildLinkedInPostContent({ text: 'Hello', author: 'Jane Doe', url: CANONICAL })).toBe(
      `LinkedIn post by Jane Doe\nSource: ${CANONICAL}\n\nHello`,
    )
    expect(buildLinkedInPostContent({ text: 'Hello' })).toBe('LinkedIn post\n\nHello')
  })

  it('hashes on the post id when known, so different text for the same post dedups', () => {
    const ref = parseLinkedInPostUrl(CANONICAL)
    expect(linkedInContentHash(ref, 'a')).toBe(linkedInContentHash(ref, 'b'))
    expect(linkedInContentHash(null, 'a')).not.toBe(linkedInContentHash(null, 'b'))
  })
})

describe('notification emails', () => {
  const emailBody = [
    'Jane Doe posted:',
    'Budgets eat a third of every producer\'s week...',
    `View post: https://www.linkedin.com/comm/feed/update/urn:li:activity:${ID}?midToken=AQ&amp;trk=eml`,
    'https://www.linkedin.com/comm/in/jane-doe-3b54a0b?trk=eml',
    '',
    'This email was intended for You (Founder)',
    'Unsubscribe: https://www.linkedin.com/comm/psettings/email-unsubscribe?x=1',
    '© 2026 LinkedIn Corporation, 1000 West Maude Avenue, Sunnyvale, CA 94085.',
  ].join('\n')

  it('detects mail sent by LinkedIn', () => {
    expect(isLinkedInNotificationEmail({ from: 'LinkedIn <notifications-noreply@linkedin.com>', body: '' })).toBe(true)
    expect(isLinkedInNotificationEmail({ from: 'updates@e.linkedin.com', body: '' })).toBe(true)
    expect(isLinkedInNotificationEmail({ from: 'someone@notlinkedin.com', body: '' })).toBe(false)
  })

  it('detects a LinkedIn notification the user forwarded', () => {
    const forwarded = `---------- Forwarded message ---------\nFrom: LinkedIn <notifications-noreply@linkedin.com>\nDate: Mon, 30 Nov 2026\n\n${emailBody}`
    expect(isLinkedInNotificationEmail({ from: 'me@example.com', body: forwarded })).toBe(true)
    expect(isLinkedInNotificationEmail({ from: 'me@example.com', body: 'From: Pat <pat@example.com>\nhello' })).toBe(false)
  })

  it('finds each distinct post linked in an email', () => {
    const refs = extractLinkedInPostRefs(`${emailBody}\n${CANONICAL}`)
    expect(refs).toHaveLength(1)
    expect(refs[0].canonicalUrl).toBe(CANONICAL)
  })

  it('drops the footer and tracking links but keeps the post and its link', () => {
    const cleaned = cleanLinkedInEmailBody(emailBody)
    expect(cleaned).toContain('Jane Doe posted:')
    expect(cleaned).toContain(`View post: ${CANONICAL}`)
    expect(cleaned).not.toMatch(/Unsubscribe|Sunnyvale|intended for|midToken|\/comm\/in\//)
  })
})
