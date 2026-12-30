import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db', () => ({ db: {} }))
import { EmailDesignSchema } from '@/lib/email-design'
import { pickHeadlines, slugFor } from '@/lib/issues'
import { renderArchive, renderForPasting, renderIssue, renderPage, renderSitemap, type NewsView } from '@/lib/news-html'
import { IssueEditSchema, PageSettingsSchema, applyEdit, readPage, takeTitle, type PublishedIssue } from '@/lib/newsletter-page'

const view = (page: object = {}): NewsView => ({
  page: PageSettingsSchema.parse({ author: 'Ana Lima', role: 'founder of Acme', ...page }),
  base: 'https://acme.example/news',
  name: 'Gardens, Weekly',
  company: 'Acme',
  look: EmailDesignSchema.parse({}).look,
  logo: null,
  photo: null,
})
const issue = (patch: Partial<PublishedIssue> = {}): PublishedIssue => ({
  slug: '2026-12-23-roses',
  at: '2026-12-23T09:00:00.000Z',
  headline: 'Roses',
  intro: 'All about roses.',
  items: [{ title: 'Roses are up', what: 'They rose.', why: 'Prices.', help: 'We count them.', helpPage: 'https://acme.example/count', sources: [{ url: 'https://news.example/a', label: 'news.example' }] }],
  also: [],
  read: { count: 212, headlines: [{ title: 'Tulips are down' }, { title: 'Roses are up', mark: 'in' }] },
  ...patch,
})
const NOW = Date.parse('2026-12-24T09:00:00Z')
const helps = (...marks: ('in' | 'help' | undefined)[]) => renderPage(view(), [issue({ read: { count: 9, headlines: marks.map((mark, i) => ({ title: `Headline ${i}`, mark })) } })], NOW)

describe('the front page', () => {
  it('says how much was read this week, and links to the issue', () => {
    const html = renderPage(view(), [issue()], NOW)
    expect(html).toContain('This week, we read 212 articles')
    expect(html).toContain('href="https://acme.example/news/2026-12-23-roses">Read this week&#39;s issue'.replace('&#39;', "'"))
    expect(html).toContain('<strong>Roses are up</strong>')
  })

  it('stops saying "this week" when the newest issue is old', () => {
    const html = renderPage(view(), [issue()], NOW + 20 * 86_400_000)
    expect(html).not.toContain('This week')
    expect(html).toContain('For the latest issue, we read 212 articles')
  })

  it('counts the stories the company can help with', () => {
    expect(helps('in', undefined)).not.toContain('can help')
    expect(helps('in', 'help')).toContain('The highlighted one is where Acme can help.')
    expect(helps('help', 'help')).toContain('The highlighted ones are where Acme can help.')
  })

  it('links the latest stories, and the lines that are in the issue, to their place in it', () => {
    const latest = issue({
      items: [...issue().items, { title: 'Hedges need trimming', what: 'Gardeners charge more.', sources: [] }],
      also: [{ text: 'Compost prices doubled in Kent.', sources: [] }],
      read: { count: 9, headlines: [{ title: 'Hedges trimming costs climb', mark: 'help' }, { title: 'Compost prices doubled', mark: 'in' }, { title: 'Something unlike the rest', mark: 'in' }, { title: 'Tulips are down' }] },
    })
    const html = renderPage(view(), [latest], NOW)
    const at = 'https://acme.example/news/2026-12-23-roses'
    for (const part of [`<a href="${at}#story-1">Roses are up</a>`, `<a href="${at}#story-2">Hedges need trimming</a>`, `<a href="${at}#story-2"><mark>Hedges trimming costs climb</mark></a>`, `<a href="${at}#also"><strong>Compost prices doubled</strong></a>`, `<a href="${at}"><strong>Something unlike the rest</strong></a>`]) expect(html).toContain(part)
    expect(html).not.toMatch(/<a [^>]*>Tulips are down/)
    const page = renderIssue(view(), latest)
    for (const id of ['story-1', 'story-2', 'also']) expect(page).toContain(`id="${id}"`)
  })

  it('works before there is an issue', () => {
    const html = renderPage(view(), [], NOW)
    expect(html).toContain('Gardens, Weekly')
    expect(html).not.toMatch(/undefined|we read|Past issues/)
  })

  it('has no script, and keeps every form and link under its own address', () => {
    const html = renderPage(view(), [issue(), issue({ slug: 'older' })], NOW)
    expect(html).not.toContain('<script')
    const own = [...html.matchAll(/(?:href|action|src)="([^"]+)"/g)].map((m) => m[1])
    expect(own.length).toBeGreaterThan(5)
    expect(own.every((url) => url.startsWith('https://acme.example/news'))).toBe(true)
  })
})

describe('many issues', () => {
  // Newest first, a week apart
  const many = (n: number) => Array.from({ length: n }, (_, i) => issue({ slug: `issue-${i}`, headline: `Headline ${i}`, at: new Date(NOW - i * 7 * 86_400_000).toISOString() }))
  const rows = (html: string) => html.match(/<h3>Headline/g)?.length ?? 0

  it('lists six past ones, and leads to the rest only when there are more', () => {
    const [seven, twenty] = [renderPage(view(), many(7), NOW), renderPage(view(), many(20), NOW)]
    expect([rows(seven), rows(twenty)]).toEqual([6, 6])
    expect(seven).not.toContain('/news/issues')
    expect(twenty).toContain('href="https://acme.example/news/issues">All issues')
    expect(renderSitemap(view(), many(7))).not.toContain('/news/issues')
    expect(renderSitemap(view(), many(20))).toContain('<loc>https://acme.example/news/issues</loc>')
  })

  it('has a page with every one by month, leading to each story', () => {
    const html = renderArchive(view(), many(20))
    expect(rows(html.replaceAll(/<h3><a [^>]*>/g, '<h3>'))).toBe(20)
    expect([...html.matchAll(/<h2>([^<]+)</g)].map((m) => m[1])).toEqual(['December 2026', 'November 2026', 'October 2026', 'September 2026', 'August 2026'])
    expect(html).toContain('<a href="https://acme.example/news/issue-19#story-1">Roses are up</a>')
    expect(html).toContain('rel="canonical" href="https://acme.example/news/issues"')
    expect(renderArchive(view(), [])).toContain('There are no issues yet.')
  })

  it('leads from one issue to three others, never itself', () => {
    const issues = many(20)
    const more = renderIssue(view(), issues[1], issues).split('aria-label="More issues"')[1]
    expect([...more.matchAll(/<li><a [^>]*>([^<]+)/g)].map((m) => m[1])).toEqual(['Headline 0', 'Headline 2', 'Headline 3'])
    expect(more).toContain('All issues')
  })
})

describe('one issue', () => {
  it('shows the story, its source, the take and the help line', () => {
    const html = renderIssue(view(), issue({ take: 'First.\n\nSecond.' }))
    for (const part of ["Ana&#39;s take", '<p>First.</p><p>Second.</p>', 'Why it matters:', 'How Acme helps:', 'href="https://news.example/a"', 'rel="canonical" href="https://acme.example/news/2026-12-23-roses"']) expect(html).toContain(part)
  })

  it('cannot be broken out of by what is in the news or typed in', () => {
    const bad = '</script><script>alert(1)</script><img src=x onerror=alert(1)>"'
    const html = renderIssue(view({ author: bad.slice(0, 70), bio: bad, how: bad }), issue({ headline: bad, intro: bad, take: bad, items: [{ title: bad, what: bad, sources: [{ url: 'https://n.example/"onclick="x', label: bad }] }] }))
    expect(html).not.toMatch(/<script>|<img src=x|"onclick=/)
    expect(html.match(/<\/script>/g)).toHaveLength(1)
  })

  it('shows a drawing or an added picture under the title, and the product under how it helps', () => {
    const [item] = issue().items
    const html = (kind: 'drawn' | 'product' | 'photo') => renderIssue(view(), issue({ items: [{ ...item, picture: { kind, path: '/pic/1', alt: 'Two "roses"' } }] }))
    const image = '<img src="https://acme.example/news/pic/1" alt="Two &quot;roses&quot;" loading="lazy">'
    for (const kind of ['drawn', 'photo'] as const) expect(html(kind)).toContain(`Roses are up</h2><p>${image}</p><p>They rose.`)
    expect(html('product')).toContain(`See how it works</a></p><p>${image}</p>`)
  })

  it('pastes as plain headings and links', () => {
    const html = renderForPasting(view({ on: true }), issue({ take: 'Mine.' }))
    expect(html).toContain('<h2>Roses are up</h2>')
    expect(html).toContain('<a href="https://acme.example/news">Get Gardens, Weekly by email</a>')
    expect(html).not.toMatch(/class=|style=/)
    expect(renderForPasting(view(), issue())).not.toContain('by email')
  })
})

it('says when an issue was corrected, to readers and search engines', () => {
  const corrected = issue({ correction: 'It was <b>five</b>.', editedAt: '2027-01-03T10:00:00.000Z' })
  const html = renderIssue(view(), corrected)
  expect(html).toContain('<strong>Correction</strong></p><p>It was &lt;b&gt;five&lt;/b&gt;.</p>')
  expect(html).toContain('"dateModified":"2027-01-03T10:00:00.000Z"')
  expect(renderForPasting(view(), corrected)).toContain('Correction')
  expect(renderSitemap(view(), [corrected])).toContain('<lastmod>2027-01-03</lastmod>')
  expect(renderIssue(view(), issue())).not.toMatch(/Correction|dateModified/)
})

it('lists every issue for search engines', () => {
  const xml = renderSitemap(view(), [issue()])
  expect(xml).toContain('<loc>https://acme.example/news/2026-12-23-roses</loc><lastmod>2026-12-23</lastmod>')
})

describe('settings', () => {
  it('are off, and safe, whatever is saved', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect([readPage(undefined).on, readPage('nonsense').on, readPage('{"on":"yes"}').on]).toEqual([false, false, false])
  })
  it('tidy an address', () => {
    expect(PageSettingsSchema.parse({ address: 'acme.example/news/' }).address).toBe('https://acme.example/news')
    expect(PageSettingsSchema.safeParse({ address: 'javascript:alert(1)' }).success).toBe(false)
  })
  it('greets nobody by name, since it has no name to use', () => {
    for (const html of [renderIssue(view(), issue({ take: 'Hi {first name}, thanks.' })), renderForPasting(view(), issue({ take: 'Hi {first name}, thanks.' }))]) expect(html).toContain('Hi there, thanks.')
  })

  it('shows who the take is from, with their photo, in place of the page\'s author', () => {
    const photo = 'a'.repeat(32)
    for (const html of [renderIssue(view(), issue({ take: 'Mine.', takeBy: { name: 'Bo <b>', photo } })), renderForPasting(view(), issue({ take: 'Mine.', takeBy: { name: 'Bo <b>', photo } }))]) {
      expect(html).toContain('Bo&#39;s take')
      expect(html).toContain(`src="https://acme.example/news/headshot/${photo}"`)
      expect(html).not.toMatch(/Ana&#39;s take|Bo <b>/)
    }
    // A first name alone is already in the title
    expect(renderIssue(view(), issue({ take: 'Mine.', takeBy: { name: 'Bo' } }))).not.toMatch(/\/headshot\/|<p>Bo<\/p>/)
  })

  it('name the take after its author', () => expect([takeTitle('Ana Lima'), takeTitle('')]).toEqual(["Ana's take", 'Our take']))
})

describe('the list of what was read', () => {
  const article = (id: string, title = `Article number ${id}`, stream: string | null = 'plants', site = id) => ({ id, title, stream, feedUrl: `https://${site}.example/x` })

  it('mixes the stories used with others, one line for each story', () => {
    const list = pickHeadlines(['a', 'b', 'c', 'd', 'e', 'f'].map((id) => article(id)), [{ title: 'Article number a', market: ['a', 'b'], help: 'We do.' }, { title: 'Article number c', market: ['c'] }])
    expect(list.filter((h) => h.mark)).toEqual([{ title: 'Article number a', mark: 'help' }, { title: 'Article number c', mark: 'in' }])
    expect(list.map((h) => h.title)).not.toContain('Article number b')
    expect(list[0].mark).toBeUndefined()
  })

  it('stays short, repeats nothing, and prefers the same topics and other publications', () => {
    const many = [article('x', 'Something about politics', 'other'), ...Array.from({ length: 30 }, (_, i) => article(`p${i}`, `Plant story ${i % 20}`, 'plants', i < 20 ? 'one' : `site${i}`)), article('a')]
    const list = pickHeadlines(many, [{ title: 'Article number a', market: ['a'] }])
    expect(list).toHaveLength(9)
    expect(new Set(list.map((h) => h.title)).size).toBe(9)
    expect(list.map((h) => h.title)).toContain('Plant story 0')
  })

  it('names a story itself when the article it came from is titled after another one', () => {
    const roundup = article('a', 'Google gives music its own Nano Banana')
    expect(pickHeadlines([roundup], [{ title: 'AI can help with quotes.', what: 'A way to turn client emails into quotes.', market: ['a'], help: 'We do.' }])).toEqual([{ title: 'AI can help with quotes', mark: 'help' }])
    // One sentence with no title of its own, under a headline about something else
    expect(pickHeadlines([roundup], [{ text: 'Enquiries are up at the town hall.', market: ['a'] }])).toEqual([])
  })

  it('fills the list from the topic the issue is mostly about', () => {
    const list = pickHeadlines([...'abc'].map((id) => article(id)).concat(article('z', 'An AI launch', 'ai'), Array.from({ length: 9 }, (_, i) => article(`ai${i}`, `Chatbot number ${i}`, 'ai')), Array.from({ length: 9 }, (_, i) => article(`p${i}`, `Plant story ${i}`, 'plants', 'one'))), [...'abcz'].map((id) => ({ title: `Article number ${id}`, market: [id] })))
    expect(list.filter((h) => !h.mark).every((h) => h.title.startsWith('Plant'))).toBe(true)
  })

  it('leaves out a story whose source is not a published article', () => {
    expect(pickHeadlines([article('a')], [{ market: ['private-email'] }]).some((h) => h.mark)).toBe(false)
  })
})

it('makes a readable address', () => {
  expect(slugFor('2026-12-23T09:00:00Z', "Rising costs, AI quotes & what's café")).toBe('2026-12-23-rising-costs-ai-quotes-whats-cafe')
  expect(slugFor('2026-12-23T09:00:00Z', 'word '.repeat(40)).length).toBeLessThanOrEqual(71)
  expect(slugFor('2026-12-23T09:00:00Z', '日本')).toBe('2026-12-23')
})

describe('an extra issue', () => {
  const special = issue({ slug: 'special', headline: 'The quarter', at: '2026-12-24T08:00:00.000Z', label: 'Special issue: <Q4>', items: [], topic: { story: '## One\n\nText', nearby: '', moment: '', links: '', signoff: '' }, read: { count: 0, headlines: [] } })

  it('goes by its name on the front page, in the archive and on its own page', () => {
    for (const html of [renderPage(view(), [special, issue()], NOW), renderPage(view(), [issue(), special], NOW), renderArchive(view(), [special]), renderIssue(view(), special)]) {
      expect(html).toContain('Special issue: &lt;Q4&gt;')
      expect(html).not.toContain('<Q4>')
    }
    expect(renderIssue(view(), special)).toContain('<p class="date">Special issue: &lt;Q4&gt;, 24 December 2026</p>')
    expect(renderIssue(view(), special)).toContain('<title>The quarter | Special issue: &lt;Q4&gt;</title>')
    expect(renderIssue(view(), issue())).toContain('23 December 2026</p>')
  })

  it('leaves what was read to the last weekly issue', () => {
    const html = renderPage(view(), [special, issue()], NOW)
    expect(html).toContain('This week, we read 212 articles')
    expect(html).toContain('/2026-12-23-roses">Read this week')
    expect(renderPage(view(), [special, issue()], NOW + 20 * 86_400_000)).toContain('For the last weekly issue, we read 212 articles')
    expect(renderPage(view(), [special], NOW)).not.toContain('we read')
  })

  it('keeps its name when it is corrected', () => {
    const { headline, intro, also, topic } = special
    const edit = IssueEditSchema.parse({ headline, intro, correction: '', take: '', items: [], also, headlines: [], topic: { ...topic, picture: false } })
    expect(applyEdit(special, edit).label).toBe('Special issue: <Q4>')
  })
})
