import { beforeEach, describe, expect, it, vi } from 'vitest'

const { results } = vi.hoisted(() => ({ results: [] as unknown[][] }))
/** Every query answers with the next queued result, whatever is chained onto it */
vi.mock('@/lib/db', () => {
  const query = (): unknown =>
    new Proxy(() => {}, {
      get: (_t, key) => (key === 'then' ? (done: (v: unknown) => void) => done(results.shift() ?? []) : query()),
      apply: () => query(),
    })
  return { db: { select: () => query() } }
})

const lead = vi.hoisted(() => ({ article: null as object | null }))
vi.mock('@/lib/article-store', async (original) => ({ ...(await original<object>()), currentArticle: async () => lead.article }))
vi.mock('@/lib/issue-numbers', () => ({ likelyNumber: async () => 7 }))

import { EmailDesignSchema } from '@/lib/email-design'
import { buildLatest, getEmailLogo } from '@/lib/weekly-email'

const design = EmailDesignSchema.parse({ newsletter: { name: 'The Weekly', replyTo: 'hi@acme.example' } })
const brand = [{ key: 'company_name', value: 'Acme' }]
const run = {
  id: 'r',
  periodStart: new Date('2026-03-17T09:00:00Z'),
  periodEnd: new Date('2026-03-24T09:00:00Z'),
  overview: { newsletter: { headline: 'H', intro: 'I', items: [{ title: 'T', what: 'W', why: 'Y', market: ['m1', 'm2', 'm3'] }], also: [] } },
}

beforeEach(() => {
  results.length = 0
  lead.article = null
})

describe('buildLatest', () => {
  it('builds the newsletter under the company name, linking only published pages', async () => {
    results.push(brand, [run], [
      { id: 'm1', source: 'rss', feedUrl: 'https://www.news.example/a' },
      { id: 'm2', source: 'email', feedUrl: 'https://private.example' },
      // Added by hand
      { id: 'm3', source: 'url', feedUrl: 'https://pasted.example/b' },
    ])
    const letter = await buildLatest('newsletter', design, 'https://distill.example')
    expect(letter).toMatchObject({ subject: 'Acme The Weekly | H', fromName: 'Acme', replyTo: 'hi@acme.example', sample: false })
    expect(letter.html).toContain('news.example')
    expect(letter.html).toContain('>Issue 7 | ')
    expect(letter.html).toContain('href="https://pasted.example/b"')
    expect(letter.html).not.toContain('private.example')
  })

  it('builds the article that stands for the newsletter, under its company or a name of its own', async () => {
    const issue = { headline: 'Build it?', preview: '', intro: 'I', story: 'It took a day.', nearby: '', moment: '', links: '', signoff: '', topic: 'T', questions: [], market: [], sources: [], check: [], by: 'person', writtenAt: 'w', savedAt: 's' }
    lead.article = { id: 'a', createdAt: '2027-01-01T09:00:00Z', issue }
    const letter = async () => {
      results.push(brand, [run], brand)
      return buildLatest('newsletter', design, 'https://distill.example')
    }
    const plain = await letter()
    expect(plain).toMatchObject({ subject: 'Acme The Weekly | Build it?', sample: false })
    expect(plain.html).toMatch(/The Weekly[^]*It took a day\./)
    // It isn't about a week
    expect(plain.html).not.toMatch(/March|Mar /)
    Object.assign(lead.article, { label: 'Q4 trends' })
    expect((await letter()).subject).toBe('Q4 trends | Build it?')
    // Its series comes before the headline, and a name that has the company in it doesn't get it twice
    Object.assign(lead.article, { label: undefined, issue: { ...issue, series: 'tech' } })
    results.push(brand, [run], brand)
    const named = EmailDesignSchema.parse({ newsletter: { name: 'Acme Weekly', series: [{ id: 'tech', name: 'Tech', icon: 'cpu' }] } })
    expect((await buildLatest('newsletter', named, 'https://distill.example')).subject).toBe('Acme Weekly | Tech : Build it?')
  })

  it('covers both weeks when it comes every 2 weeks, while Signals covers its own', async () => {
    const every2 = EmailDesignSchema.parse({ newsletter: { every: 2, start: '2026-03-09' } })
    const at = { ...run, periodStart: new Date('2026-03-16T07:00:00Z'), periodEnd: new Date('2026-03-23T07:00:00Z') }
    results.push(brand, [at])
    expect((await buildLatest('newsletter', every2, 'https://distill.example')).html).toMatch(/9 Mar|Mar 9|March 9|9 March/)
    results.push(brand, [at])
    expect((await buildLatest('newsletter', design, 'https://distill.example')).html).not.toMatch(/9 Mar\b|Mar 9\b|March 9\b|9 March/)
  })

  it.each(['newsletter', 'signals'] as const)('shows a sample %s before the first synthesis', async (edition) => {
    results.push(brand, [])
    const letter = await buildLatest(edition, design, 'https://distill.example')
    expect(letter.sample).toBe(true)
    expect(letter.html).toContain('sample text')
  })
})

describe('the Signals email', () => {
  it('opens its subject with the short company name', async () => {
    results.push([{ key: 'company_name', value: 'Acme - Event Finance' }], [])
    expect((await buildLatest('signals', design, 'https://distill.example')).subject).toMatch(/^Acme Weekly Signals: 1 signal \(/)
  })
})

describe('getEmailLogo', () => {
  it('serves a PNG but never an SVG', async () => {
    results.push([{ value: `data:image/png;base64,${Buffer.from('png').toString('base64')}` }], [{ value: 'data:image/svg+xml;base64,AAAA' }], [])
    expect(await getEmailLogo()).toEqual({ type: 'image/png', bytes: Buffer.from('png') })
    expect(await getEmailLogo()).toBeNull()
    expect(await getEmailLogo()).toBeNull()
  })
})
