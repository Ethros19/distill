import { beforeEach, describe, expect, it, vi } from 'vitest'

const { rows, readPage, chooseGraphics } = vi.hoisted(() => ({ rows: { queue: [] as unknown[][] }, readPage: vi.fn(), chooseGraphics: vi.fn() }))
/** Every query answers with the next queued result, whatever is chained onto it */
vi.mock('@/lib/db', () => {
  const query = (): unknown =>
    new Proxy(() => {}, {
      get: (_t, key) => (key === 'then' ? (done: (v: unknown) => void) => done(rows.queue.shift() ?? []) : query()),
      apply: () => query(),
    })
  return { db: { select: () => query() } }
})
vi.mock('@/lib/read-page', async (original) => ({ ...(await original<object>()), readPage }))
vi.mock('@/lib/choose-graphics', () => ({ chooseGraphics }))

import type { LLMProvider } from '@/lib/llm/provider'
import { formatted } from '@/lib/formatted'
import { articleText } from '@/lib/read-page'
import { pointsOf, type TopicIssue } from '@/lib/topic-issue'
import { creditStory, linkSources, loadArticles, parseFound, parseIdeas, readArticle, suggestTopics, unsourced, writeTopicIssue } from '@/lib/topic-writer'

const at = new Date('2026-12-28T00:00:00Z')
const row = (id: string, patch: object = {}) => ({ id, url: `https://www.${id}-news.com/story`, contributor: `The ${id}`, summary: `About ${id}`, content: `Title ${id}\n${'Long text here. '.repeat(200)}`, createdAt: at, publishedAt: null, ...patch })
const voice = { strategy: 'Be direct', wording: 'British', covers: 'live events', publicAbout: 'Acme' }
const abc = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]

const generateText = vi.fn()
const provider = { generateText } as unknown as LLMProvider

beforeEach(() => {
  rows.queue = []
  generateText.mockReset()
  readPage.mockReset().mockResolvedValue(null)
  chooseGraphics.mockReset().mockResolvedValue(new Map())
})

describe('the articles it may use', () => {
  it('needs a public address, and takes each one once', async () => {
    rows.queue = [[row('a'), row('a2', { url: 'https://www.a-news.com/story' }), row('b', { url: 'http://localhost/x' }), row('c', { url: null })]]
    expect(await loadArticles(7)).toMatchObject([{ id: 'a', title: 'Title a', label: 'a-news.com', at }])
  })

  it('reads the page when only a summary is stored, and says when it could not', async () => {
    const [short] = [{ ...row('a', { content: 'Title a' }), title: 'Title a', label: 'a-news.com', at }]
    expect(await readArticle(short, 5000)).toEqual({ text: 'Title a\nAbout a', full: false })
    const paragraph = 'She built it in one day and then spent a year checking it. '
    readPage.mockResolvedValue({ html: `<nav><p>${'Menu. '.repeat(50)}</p></nav><article>${`<p>${paragraph}</p>`.repeat(80)}</article>` })
    const read = await readArticle(short, 3000)
    expect(read).toMatchObject({ full: true })
    expect(read.text).toHaveLength(3000)
    expect(read.text).not.toContain('Menu')
  })

  it('leaves menus and buttons out of a page', () => {
    expect(articleText('<main><p>Share</p><h2>The first version</h2><p>It took one day to build, and everyone was impressed by it at first.</p><p>Subscribe</p></main>')).toBe('The first version\nIt took one day to build, and everyone was impressed by it at first.')
  })
})

describe('a page written to slow Distill down', () => {
  it.each(['<article ', '<form>', '<nav', '<main>', '<form></form ', '</article>'])('is read quickly when it is full of %s', (part) => {
    const started = performance.now()
    articleText(part.repeat(1_500_000 / part.length))
    expect(performance.now() - started).toBeLessThan(2_000)
  })

  it('keeps the article when a part around it is never closed', () => {
    const text = 'It took one day to build, and everyone was impressed by it at first.'
    expect(articleText(`<body><FORM><Article><Nav>Menu.</Nav><p>${text}</p></Article>`)).toBe(text)
  })
})

describe('suggestions', () => {
  it('drops an idea without an article, and numbers that do not exist', () => {
    const answer = '```json\n{"topics":[{"topic":"One","why":"w","articles":[2,2,9]},{"topic":"Two","why":"w","articles":[12]}]}\n```'
    expect(parseIdeas(answer, abc)).toEqual([{ topic: 'One', why: 'w', market: ['b'] }])
  })

  it('says what was told lately and what was turned down', async () => {
    rows.queue = [[row('a')], [{ topic: 'Told before', headline: null }]]
    generateText.mockResolvedValue('{"topics":[{"topic":"One","why":"w","articles":[1]}]}')
    expect(await suggestTopics(voice, provider, { turnedDown: ['Turned down'] })).toEqual([{ topic: 'One', why: 'w', market: ['a'] }])
    const { system, prompt } = generateText.mock.calls[0][0]
    expect(prompt).toMatch(/Told before[^]*Turned down/)
    expect(system).toContain('live events')
  })

  it('asks nothing in a week without articles', async () => {
    expect(await suggestTopics(voice, provider)).toEqual([])
    expect(generateText).not.toHaveBeenCalled()
  })
})

describe('finding the articles', () => {
  it('gives each article one job, and never one that does not exist', () => {
    expect(parseFound('{"main":[1,1,9],"nearby":[1,2],"links":[2,3,4]}', abc)).toEqual({ main: ['a'], nearby: ['b'], links: ['c', 'd'] })
  })

  it('leads with the article behind the suggestion, and loses none of the others', () => {
    expect(parseFound('{"main":[1],"nearby":[2],"links":[]}', abc, ['c', 'b'])).toEqual({ main: ['c', 'a'], nearby: ['b'], links: [] })
    expect(parseFound('{"main":[],"nearby":[],"links":[2]}', abc, ['c', 'b'])).toEqual({ main: ['c', 'b'], nearby: [], links: [] })
  })
})

describe('what can be traced', () => {
  const sources = [{ url: 'https://a.example/x_(1)', title: 'The [first] one', label: 'a.example' }, { url: 'https://b.example', title: '', label: 'b.example' }]

  it('only links to the articles it was given', () => {
    expect(linkSources('[built it](S1), [this](S7), [that](https://evil.example), ![pic](S1) and https://loose.example here [S2].', sources)).toBe('[built it](https://a.example/x_%281%29), this, that, pic and  here.')
  })

  it.each([
    '[a [b]](https://evil.com/x)', '[a\\]b](https://evil.com)', 'See www.evil.com/login now', 'Write to me@evil.com today', '[text][1]\n\n[1]: https://evil.com', '[1]: mailto:me@evil.com\n\n[text][1]',
    '<https://evil.com>', '[a](<https://evil.com>)', '[![pic](https://evil.com/a.png)](https://evil.com)', '- [x](https://evil.com "S1")', '**[x](HTTPS://EVIL.COM)**', '[a](S1)[b](https://a.example/x_%281%29.evil.com)', '[out [in](https://evil.com)](https://evil.com)',
  ])('leaves no way out in %s', (text) => {
    const html = formatted(linkSources(text, sources), { heading: 'h3', firstName: 'x', base: '' })
    expect([...html.matchAll(/(?:href|src)="([^"]*)"/g)].map((m) => m[1]).filter((href) => href !== 'https://a.example/x_%281%29')).toEqual([])
  })

  it('credits the story when the AI forgot to', () => {
    expect(creditStory('See [it](https://a.example/x_%281%29).', sources.slice(0, 1))).toBe('See [it](https://a.example/x_%281%29).')
    expect(creditStory('No links.', sources)).toBe('No links.\n\n*Read the original: [The first one](https://a.example/x_%281%29), [b.example](https://b.example)*')
  })

  it('finds figures and quotes that no article holds', () => {
    const article = 'It cost $10,000 over 12 months. \u201cIf we could have bought it, we should have,\u201d he said. Up 5.5%.'
    expect(unsourced('It cost **$10,000** in 12 months, up 5.5%. "If we could have bought it, we should have."\n\n1. One\n2. Two', [article])).toEqual([])
    expect(unsourced('$5 billion, 40%, up 6% to 10%, from $500K to $2 million', ['$5 million for 40 people, up 6 to 10%. $500,000 to 2m.'])).toEqual(['$5 billion', '40%'])
    expect(unsourced('It cost $20,000. He said "we would never do it again", and a "nice try".', [article])).toEqual(['"we would never do it again"', '$20,000'])
  })
})

describe('writing the issue', () => {
  const written = { headline: '**Why** build?', preview: 'P', intro: 'See [this](S1).', story: '## Day one\n\nIt took 7 days.', nearby: '## Closer to home\n\nN', links: '## Also\n\n- [L](S2)', questions: ['1', '2', '3', '4', '5'] }

  it('uses the full articles, and leaves the person their own parts', async () => {
    rows.queue = [[row('a'), row('b'), row('c')]]
    generateText.mockResolvedValueOnce('{"main":[1],"nearby":[],"links":[2]}').mockResolvedValueOnce(JSON.stringify(written))
    const issue = await writeTopicIssue('Why build?', voice, provider)
    expect(issue).toMatchObject({
      topic: 'Why build?', headline: 'Why build?', intro: 'See this.', moment: '', by: 'distill', market: ['a', 'b'], check: ['7'],
      // Without an article there is nothing it could be based on
      nearby: '',
      links: '## Also\n\n- [L](https://www.b-news.com/story)',
      sources: [{ id: 'a', full: true }, { id: 'b', full: true, link: true }],
    })
    expect(issue.story).toContain('Read the original: [Title a](https://www.a-news.com/story)')
    expect(issue.questions).toHaveLength(4)
    expect(generateText.mock.calls.map(([{ quality }]) => quality)).toEqual(['best', 'deep'])
    expect(generateText.mock.calls[1][0].prompt).toContain('Long text here.')
    expect(generateText.mock.calls[1][0].prompt).not.toContain('Title c')
  })

  it('makes points about one theme from more articles, crediting only those it used', async () => {
    rows.queue = [['a', 'b', 'c', 'd', 'e'].map((id) => row(id))]
    const story = '## One\n\nSee [this](S1).\n\n## Two\n\nAnd [that](S4).'
    generateText.mockResolvedValueOnce('{"main":[1,2,3,4],"links":[5]}').mockResolvedValueOnce(JSON.stringify({ ...written, story }))
    const issue = await writeTopicIssue('Build or buy?', voice, provider, [], 6)
    expect(issue.story).toBe('## One\n\nSee [this](https://www.a-news.com/story).\n\n## Two\n\nAnd [that](https://www.d-news.com/story).')
    expect(issue).toMatchObject({ nearby: '', market: ['a', 'b', 'c', 'd', 'e'] })
    expect(issue.sources.at(-1)).toMatchObject({ id: 'e', link: true })
    expect(pointsOf(issue as TopicIssue).map(({ title, market }) => [title, market])).toEqual([['One', ['a']], ['Two', ['d']]])
    for (const [{ system }] of generateText.mock.calls) expect(system).toContain('makes 6 points about it')
    // One that forgot every link still says where it is from
    rows.queue = [[row('a'), row('b')]]
    generateText.mockResolvedValueOnce('{"main":[1],"nearby":[],"links":[]}').mockResolvedValueOnce(JSON.stringify(written))
    expect((await writeTopicIssue('T', voice, provider, [], 6)).story).toContain('Read the original: [Title a]')
  })

  it('says so when nothing was read about the topic', async () => {
    rows.queue = [[row('a')]]
    generateText.mockResolvedValueOnce('{"main":[],"nearby":[],"links":[1]}')
    await expect(writeTopicIssue('Submarines', voice, provider)).rejects.toThrow('hasn\'t read an article about "Submarines"')
    await expect(writeTopicIssue('Submarines', voice, provider)).rejects.toThrow("hasn't read any articles lately")
  })

  it('still stands without a drawing', async () => {
    rows.queue = [[row('a')]]
    chooseGraphics.mockRejectedValue(new Error('no'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    generateText.mockResolvedValueOnce('{"main":[1]}').mockResolvedValueOnce(JSON.stringify(written))
    expect(await writeTopicIssue('T', voice, provider)).not.toHaveProperty('graphic')
  })
})
