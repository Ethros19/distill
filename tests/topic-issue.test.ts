import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db', () => ({ db: {} }))
import { EmailDesignSchema, FONTS, FONT_NAMES, pointsPerIssue, postsPerIssue } from '@/lib/email-design'
import { FIRST_NAME, renderNewsletter, type NewsletterContent } from '@/lib/digest'
import { IssueFileSchema, LoadedIssueSchema, toIssueFile } from '@/lib/issue-file'
import { renderForPasting, renderIssue, renderPage, type NewsView } from '@/lib/news-html'
import { IssueEditSchema, PageSettingsSchema, applyEdit, type PublishedIssue } from '@/lib/newsletter-page'
import { findForThemePrompt, suggestThemesPrompt, writeThemePrompt } from '@/lib/llm/topic-prompt'
import { TopicWordsSchema, blocksOf, needsTopic, partIds, plainWords, pointsOf, type TopicIssue } from '@/lib/topic-issue'

const words = {
  headline: 'Why not <build> it?',
  preview: 'It took a day & a year',
  intro: 'A question we all ask.',
  story: '## The first day\n\nShe built it in a [day](https://news.example/a).\n\n## The year after\n\n- **Trust** came late.',
  nearby: '## Closer to home\n\nA venue tried it too.',
  moment: '',
  links: '## Also worth a click\n\n- **Roses:** [up 5%](https://news.example/b)',
  signoff: 'Thanks!\n\nAna',
}
const topicIssue: TopicIssue = { ...words, topic: 'Build it?', questions: ['PRIVATE QUESTION'], market: ['m1'], sources: [], check: ['PRIVATE CHECK'], by: 'distill', writtenAt: 'w', savedAt: 's' }

describe('the parts of an issue', () => {
  it('starts a block at each second-level heading, but not inside code', () => {
    expect(blocksOf('Before\n\n## One **bold** ##\ntext\n### Small\n```\n## not one\n```\n## Two')).toEqual([
      { title: '', text: 'Before' },
      { title: 'One bold', text: 'text\n### Small\n```\n## not one\n```' },
      { title: 'Two', text: '' },
    ])
    expect(blocksOf(' \n\n')).toEqual([])
  })

  it('has a point for each heading, with the articles it links to', () => {
    const sources = [{ id: 'a', url: 'https://news.example/a', label: '', title: '', full: true }]
    expect(pointsOf({ ...topicIssue, story: `Before.\n\n${words.story}`, sources })).toEqual([
      { title: 'The first day', text: 'Before.\n\nShe built it in a [day](https://news.example/a).', market: ['a'] },
      { title: 'The year after', text: '- **Trust** came late.', market: ['m1'] },
      { title: 'Closer to home', text: 'A venue tried it too.', market: ['m1'] },
    ])
    expect(pointsOf({ ...topicIssue, story: 'No headings.', nearby: '' })).toEqual([{ title: words.headline, text: 'No headings.', market: ['m1'] }])
    expect(pointsOf({ ...topicIssue, story: 'No headings.' }).map((p) => p.title)).toEqual([words.headline, 'Closer to home'])
  })

  it('finds each part by its heading, so a link never opens another one', () => {
    const at = (...titles: string[]) => partIds(titles.map((title) => ({ title })))
    expect(at('First', 'Second')).toEqual(['story-first', 'story-second'])
    expect(at('Second')).toEqual(['story-second'])
    expect(at("It's 5% & <up>", 'Take', 'First', 'first!', '花の値段', '!?', 'First 2')).toEqual(['story-its-5-up', 'story-take', 'story-first', 'story-first--2', 'story-花の値段', 'story', 'story-first-2'])
  })

  it('has as many points as there are LinkedIn posts for an issue, when it is about one theme', () => {
    const points = (newsletter: object) => pointsPerIssue(EmailDesignSchema.parse({ newsletter }).newsletter)
    expect(points({ every: 2 })).toBe(0)
    expect(points({ every: 2, theme: true })).toBe(6)
    expect(points({ theme: true })).toBe(3)
    expect([points({ theme: true, postDays: [] }), points({ theme: true, every: 2, postDays: [0, 1, 2, 3, 4, 5, 6] })]).toEqual([3, 8])
  })

  it('has as many points, and posts, as someone chose', () => {
    const counts = (newsletter: object) => {
      const set = EmailDesignSchema.parse({ newsletter }).newsletter
      return [pointsPerIssue(set), postsPerIssue(set)]
    }
    expect([1, 4, 10].map((points) => counts({ every: 2, theme: true, points }))).toEqual([[1, 1], [4, 4], [10, 10]])
    expect(counts({ every: 2, theme: true })).toEqual([6, 6])
    // One story makes no points, so its posts follow the days
    expect(counts({ every: 2, points: 4 })).toEqual([0, 6])
    for (const points of [0, 11, 2.5]) expect(EmailDesignSchema.safeParse({ newsletter: { points } }).success).toBe(false)
  })

  it('asks for the number of points in words that fit it', () => {
    expect(writeThemePrompt(6)).toContain('6 points, each 50 to 90 words')
    expect(writeThemePrompt(1)).toContain('One point, 200 to 350 words')
    for (const prompt of [suggestThemesPrompt, findForThemePrompt, writeThemePrompt]) expect(prompt(1)).not.toMatch(/\b1 (different )?points?\b|fewer than 1/)
  })

  it('reads Markdown as the words a reader sees', () => {
    expect(plainWords('## A [link](https://x.example) and **bold**, _soft_ &amp; 2 * 3\n> said ![a picture](/x)')).toBe('A link and bold, soft & 2 * 3\nsaid')
  })

  it('knows when someone still has to choose', () => {
    expect([needsTopic({ format: 'topic' }), needsTopic({ format: 'topic', issue: topicIssue }), needsTopic({ format: 'survey' }), needsTopic({}), needsTopic(null)]).toEqual([true, false, false, false, false])
  })

  it('needs a subject line and a story, and fills in the rest', () => {
    expect(TopicWordsSchema.parse({ headline: ' H ', story: 'S' })).toEqual({ headline: 'H', preview: '', intro: '', story: 'S', nearby: '', moment: '', links: '', signoff: '' })
    expect(TopicWordsSchema.safeParse({ headline: 'H', story: ' ' }).success).toBe(false)
    expect(TopicWordsSchema.safeParse({ headline: '', story: 'S' }).success).toBe(false)
  })
})

describe('an issue file', () => {
  const file = { distill: 'issue', headline: 'H', story: 'S', picture: { name: 'cover' }, pictures: { cover: 'data:image/png;base64,AAAA' } }

  it('can hold as little as a subject line and a story', () => {
    expect(IssueFileSchema.parse({ distill: 'issue', headline: 'H', story: 'S' })).toMatchObject({ take: '', pictures: {} })
    expect(IssueFileSchema.parse(file).picture).toEqual({ name: 'cover', alt: '' })
  })

  it('refuses other files, and pictures that are not PNG or JPEG', () => {
    expect(IssueFileSchema.safeParse({ ...file, distill: undefined }).success).toBe(false)
    expect(IssueFileSchema.safeParse({ ...file, pictures: { cover: 'data:image/svg+xml;base64,AAAA' } }).success).toBe(false)
    expect(IssueFileSchema.safeParse({ ...file, pictures: { cover: 'https://elsewhere.example/a.png' } }).success).toBe(false)
    expect(LoadedIssueSchema.safeParse({ headline: 'H', story: 'S', photo: '../../secret' }).success).toBe(false)
  })
})

const content = (patch: Partial<NewsletterContent> = {}): NewsletterContent => ({
  periodStart: new Date('2026-12-28T07:00:00Z'),
  periodEnd: new Date('2027-01-04T07:00:00Z'),
  newsletter: { headline: 'SURVEY', intro: 'SURVEY INTRO', items: [{ title: 'SURVEY STORY', what: 'w', why: '', market: [] }], also: [{ text: 'SURVEY LINE', market: [] }], format: 'topic', issue: topicIssue },
  links: new Map(),
  ...patch,
})

describe('the email', () => {
  const design = (newsletter: object = {}) => EmailDesignSchema.parse({ newsletter })
  const html = (patch?: Partial<NewsletterContent>, set?: object) => renderNewsletter(content(patch), design(set), { base: 'https://distill.example' })

  it('tells the one story in order, with the take after it, and nothing of the survey', () => {
    const email = html({ take: { title: 'My take: look closer', text: 'I **like** it.' } })
    const places = ['It took a day &amp; a year', 'Why not &lt;build&gt; it?', `Hello ${FIRST_NAME}! A question`, 'The first day', 'The year after', 'My take: look closer', 'Closer to home', 'Also worth a click', 'Thanks!'].map((text) => email.indexOf(text))
    expect(places.every((at, i) => at > (places[i - 1] ?? -1))).toBe(true)
    expect(email).toContain('href="https://news.example/a"')
    expect(email).not.toMatch(/SURVEY|PRIVATE|<build>/)
  })

  it('shows the picture under the opening, and those in the text from an address mail apps can open', () => {
    const photo = `/product-picture/${'a'.repeat(32)}`
    const email = html({
      picture: { kind: 'photo', src: 'https://distill.example/x.png', alt: 'A day' },
      newsletter: { ...content().newsletter, issue: { ...topicIssue, moment: `## A play\n\n![A dancer](${photo})` } },
    })
    expect(email.indexOf('https://distill.example/x.png')).toBeLessThan(email.indexOf('The first day'))
    expect(email).toContain(`src="https://distill.example${photo}"`)
  })

  it('is short when the issue is on the web page: its opening, a line for each part that leads to it there, and the links at the end', () => {
    const address = 'https://www.acme.example/news/why-not'
    const patch = { address, take: { title: 'My take: look closer', text: 'I like it.' }, picture: { kind: 'photo' as const, src: 'https://distill.example/x.png', alt: 'A day' } }
    const email = html(patch)
    expect(email).toContain('Read it on acme.example')
    for (const text of ['Why not &lt;build&gt; it?', `Hello ${FIRST_NAME}! A question`, 'In this issue', 'Also worth a click', 'https://news.example/b', 'Thanks!', 'https://distill.example/x.png']) expect(email).toContain(text)
    for (const text of ['She built it', 'came late', 'I like it', 'A venue tried it too', 'news.example/a']) expect(email).not.toContain(text)

    // Every line leads to a part that is there
    const view: NewsView = { page: PageSettingsSchema.parse({ on: true }), base: 'https://www.acme.example/news', name: 'Weekly', company: 'Acme', every: 1, look: design().look, logo: null, photo: null }
    const { story, nearby, moment, links, signoff } = topicIssue
    const page = renderIssue(view, { slug: 'why-not', at: '2026-12-30T14:00:00Z', headline: 'H', intro: '', items: [], also: [], take: 'I like it.', topic: { story, nearby, moment, links, signoff }, read: { count: 0, headlines: [] } })
    const ids = [...email.matchAll(/why-not#([\w-]+)"/g)].map(([, id]) => id)
    expect(new Set(ids).size).toBe(4)
    for (const id of ids) expect(page).toContain(`id="${id}"`)
  })

  it('can be a survey again without losing the issue', () => {
    const email = html({ newsletter: { ...content().newsletter, format: 'survey' } })
    expect(email).toContain('SURVEY STORY')
    expect(email).not.toContain('Closer to home')
  })
})

describe('for phones first', () => {
  const html = (look: object = {}) => renderNewsletter(content(), EmailDesignSchema.parse({ look, newsletter: { buttonLabel: 'Go', buttonUrl: 'https://acme.example' } }), {})

  it('is laid out for a phone, and widened only where the screen is', () => {
    expect(html()).toContain('@media (min-width: 601px)')
    expect(html()).not.toContain('max-width: 600px')
    expect(html()).toMatch(/<h1 class="title" style="[^"]*font-size:27px/)
    expect(html()).toMatch(/class="button"[^>]*style="display:block/)
  })

  it('sets the headlines and the text in the fonts that were chosen', () => {
    expect(html()).toMatch(/<h1[^>]*font-family:Georgia/)
    expect(html({ headlineFont: null })).not.toMatch(/<h[123][^>]*font-family/)
    const mixed = html({ font: 'verdana', headlineFont: 'palatino' })
    expect(mixed).toContain('font-family:Verdana, Geneva')
    const headings = [...mixed.matchAll(/<h[123][^>]*>/g)].map(([tag]) => tag)
    expect(headings.length).toBeGreaterThan(3)
    expect(headings.every((tag) => tag.includes('font-family:Palatino'))).toBe(true)
    // A quote mark in a font's name would end the style early
    expect(FONT_NAMES.every((name) => !FONTS[name].css.includes('"'))).toBe(true)
  })

  it('has serif headlines and plain text unless someone chooses otherwise', () => {
    expect(EmailDesignSchema.parse({ look: { font: 'verdana' } }).look).toMatchObject({ font: 'verdana', headlineFont: 'serif' })
    // Unless someone wants one font for both
    expect(EmailDesignSchema.parse({ look: { headlineFont: null } }).look).toMatchObject({ font: 'sans', headlineFont: null })
  })
})

describe('the web page', () => {
  const view: NewsView = { page: PageSettingsSchema.parse({ author: 'Ana Lima', on: true }), base: 'https://acme.example/news', name: 'Weekly', company: 'Acme', every: 1, look: EmailDesignSchema.parse({}).look, logo: null, photo: null }
  const { story, nearby, moment, links, signoff } = words
  const published: PublishedIssue = {
    slug: '2027-01-05-build',
    at: '2027-01-05T14:00:00.000Z',
    headline: words.headline,
    intro: words.intro,
    take: 'Mine, {first name}.',
    items: [],
    also: [],
    topic: { story, nearby, moment, links, signoff, takeHeading: 'My take: look closer', picture: { kind: 'photo', path: '/product-picture/x', alt: 'A <day>' } },
    read: { count: 9, headlines: [{ title: 'Built in a day', mark: 'in' }] },
  }

  it('has the same order as the email, and links to each part of the story', () => {
    const html = renderIssue(view, published)
    const places = ['Why not &lt;build&gt; it?</h1>', 'alt="A &lt;day&gt;"', 'id="story-the-first-day"', 'id="story-the-year-after"', 'My take: look closer', 'Closer to home', 'Also worth a click', 'Thanks!'].map((text) => html.indexOf(text))
    expect(places.every((at, i) => at > (places[i - 1] ?? -1))).toBe(true)
    expect(html).toContain('Mine, there.')
    const front = renderPage(view, [published])
    expect(front).toContain('#story-the-year-after">The year after')
    expect(front).toContain('<strong>Built in a day</strong>')
    expect(front).toMatch(/<a class="shot" href="[^"]*\/2027-01-05-build"><p><img src="[^"]*\/product-picture\/x" alt="A &lt;day&gt;">/)
    expect(renderPage(view, [{ ...published, topic: { ...published.topic!, picture: undefined } }])).not.toContain('class="shot"')
  })

  it('can be pasted into a blog', () => {
    const html = renderForPasting(view, published)
    expect(html).toContain('<h2>The first day</h2>')
    expect(html).toContain('<h2>My take: look closer</h2>')
  })

  it('can be corrected, and keeps its picture unless it is taken out', () => {
    const edit = (patch: object) => IssueEditSchema.parse({ headline: 'H', intro: '', correction: '', take: '', items: [], also: [], headlines: [], topic: { story: 'New', nearby, moment, links, signoff, takeHeading: '', picture: true, ...patch } })
    expect(applyEdit(published, edit({})).topic).toEqual({ story: 'New', nearby, moment, links, signoff, picture: published.topic!.picture })
    expect(applyEdit(published, edit({ picture: false })).topic).not.toHaveProperty('picture')
    expect(applyEdit(published, IssueEditSchema.parse({ ...edit({}), topic: undefined, items: [{ from: 0, title: 't', what: 'w', why: '', help: '', helpPage: '', sources: [], picture: false }] })).topic).toEqual(published.topic)
    expect(IssueEditSchema.safeParse({ ...edit({}), topic: undefined }).success).toBe(false)
    expect(IssueEditSchema.safeParse({ ...edit({}), topic: { ...edit({}).topic, story: '' } }).success).toBe(false)
  })
})

describe('saving an issue as a file', () => {
  const words = { headline: 'H', preview: 'P', intro: 'I', story: `## S\n\n![Room](/product-picture/${'a'.repeat(32)}) and [a link](https://news.example/a)`, nearby: '', moment: `![Again](/product-picture/${'a'.repeat(32)})`, links: '', signoff: 'Bye' }
  const png = 'data:image/png;base64,AAAA'

  it('gives a file that can be loaded, with each picture in it once', async () => {
    const asked: string[] = []
    const file = await toIssueFile({ words, topic: 'T', take: `Mine ![B](/product-picture/${'b'.repeat(32)})`, takeHeading: 'My take', picture: { src: '/email-graphic/x.png', alt: 'A chart' } }, async (src) => (asked.push(src), png))
    expect(IssueFileSchema.parse(JSON.parse(JSON.stringify(file)))).toEqual(file)
    expect(asked).toEqual([`/product-picture/${'a'.repeat(32)}`, `/product-picture/${'b'.repeat(32)}`, '/email-graphic/x.png'])
    expect(file).toMatchObject({ topic: 'T', story: '## S\n\n![Room](picture:picture-1) and [a link](https://news.example/a)', moment: '![Again](picture:picture-1)', take: 'Mine ![B](picture:picture-2)', takeHeading: 'My take', picture: { name: 'cover', alt: 'A chart' }, pictures: { 'picture-1': png, 'picture-2': png, cover: png } })
  })

  it('says what is missing, and never leaves a picture out quietly', async () => {
    const issue = { words, topic: '', take: '', takeHeading: '' }
    await expect(toIssueFile({ ...issue, words: { ...words, story: '' } }, async () => png)).rejects.toThrow('The story is empty')
    await expect(toIssueFile(issue, async () => { throw new Error('gone') })).rejects.toThrow('gone')
  })
})
