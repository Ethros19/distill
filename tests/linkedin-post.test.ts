import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { store, runs, generateText, publicLinks, findTags, helpPages, getEmailLogo } = vi.hoisted(() => ({
  store: new Map<string, string>(),
  runs: [] as { id: string; overview: unknown }[],
  generateText: vi.fn(),
  publicLinks: vi.fn(),
  findTags: vi.fn(),
  helpPages: vi.fn(),
  getEmailLogo: vi.fn(),
}))

vi.mock('drizzle-orm', async (original) => ({ ...(await original<object>()), eq: (_column: unknown, value: string) => value }))
vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        where: (key: unknown) =>
          typeof key === 'string'
            ? Object.assign(Promise.resolve(store.has(key) ? [{ value: store.get(key) }] : []), { limit: async () => runs.filter((r) => r.id === key) })
            : { orderBy: () => ({ limit: async () => runs.slice(0, 1) }) },
      }),
    }),
    insert: () => ({ values: ({ key, value }: { key: string; value: string }) => ({ onConflictDoUpdate: async () => void store.set(key, value) }) }),
  },
}))
vi.mock('@/lib/company-config', () => ({ getWorkspaceProfile: async () => ({ companyName: 'Acme', productContext: 'SECRET ROADMAP' }) }))
vi.mock('@/lib/llm/provider-factory', () => ({ getLLMProviderAsync: async () => ({ generateText }) }))
vi.mock('@/lib/product-pages', () => ({ helpPages }))
const rhythm = vi.hoisted(() => ({ every: 1, start: '', postDays: [] as number[], series: [] as object[], theme: false, points: null as number | null }))
vi.mock('@/lib/weekly-email', () => ({ publicLinks, getEmailLogo, getEmailDesign: async () => ({ look: { color: '#4f46e5', logo: true }, newsletter: { ...rhythm, socials: { linkedin: '' } } }) }))
vi.mock('@/lib/who-to-tag', async (original) => ({ ...(await original<object>()), findTags }))

const draftOf = vi.hoisted(() => ({ run: null as string | null }))
const web = vi.hoisted(() => ({ page: { on: false, address: '' }, saved: {} as object }))
vi.mock('@/lib/page-store', () => ({ draftRun: async () => draftOf.run, getPage: async () => web.page, getSavedIssue: async () => web.saved }))

const lead = vi.hoisted(() => ({ article: null as object | null, leads: true }))
vi.mock('@/lib/article-store', async (original) => ({ ...(await original<object>()), currentArticle: async () => lead.article, leadArticle: async () => (lead.leads ? lead.article : null) }))

import { drawLinkedInImage, editLinkedInPost, getLinkedInPosts, moveLinkedInPost, writeLinkedInPost } from '@/lib/linkedin-post'

const run = (id: string) => ({
  id,
  createdAt: new Date('2027-01-04T07:05:00Z'),
  overview: {
    bottomLine: 'PRIVATE BOTTOM LINE',
    items: [{ title: 'PRIVATE TITLE', what: 'w', why: 'PRIVATE WHY', action: 'PRIVATE STEP', market: ['a'], inside: ['call-1'] }],
    newsletter: {
      headline: 'H',
      intro: 'I',
      items: [{ title: 'Flour is up', what: 'Prices rose 5%.', why: 'Bread likely costs more.', help: 'PRIVATE PITCH', market: ['a'] }],
      also: [{ text: 'An oven recall.', market: ['b'] }],
    },
  },
})

const image = { figure: '5%', line: 'more for flour', credit: 'Bakery News', photo: 'Your oven' }
const bakery = { name: 'Bakery News', kind: 'page', url: 'https://www.linkedin.com/company/bakery/', found: true }
const oven = { name: 'Oven Digest', kind: 'page', url: 'https://www.linkedin.com/company/oven/', found: true }
const edit = (text: string, color?: string) => ({ text, figure: '6%', line: 'l', color })
const choose = (story: number, synthesisId = 'run-1') => ({ synthesisId, story })

beforeEach(() => {
  store.clear()
  Object.assign(lead, { article: null, leads: true })
  runs.splice(0, runs.length, run('run-1'))
  generateText.mockReset().mockResolvedValue(JSON.stringify({ stories: [2, 2, 9], paragraphs: ['First.', 'Second?'], image }))
  getEmailLogo.mockReset().mockResolvedValue(null)
  helpPages.mockReset().mockResolvedValue([])
  findTags.mockReset().mockResolvedValue(new Map([['a', [bakery]], ['b', [oven]]]))
  publicLinks.mockReset().mockResolvedValue(new Map([['b', { url: 'https://news.example/oven', label: 'news.example' }]]))
})

describe('LinkedIn post', () => {
  it('is written from the public newsletter alone, and lists the sources of the stories it used', async () => {
    expect(await writeLinkedInPost('ethan', 'me')).toEqual({
      post: { text: 'First.\n\nSecond?', story: 2, title: 'An oven recall.', image, sources: [{ url: 'https://news.example/oven', label: 'news.example' }], tags: [oven] },
      suggested: 2,
    })
    const { system, prompt } = generateText.mock.calls[0][0]
    expect(prompt).toContain('1. Flour is up')
    expect(prompt).toContain('2. An oven recall.')
    expect(`${system}${prompt}`).not.toMatch(/PRIVATE|SECRET|call-1/)
    expect(publicLinks.mock.calls[0][0].also.map((s: { market: string[] }) => s.market)).toEqual([['b']])
  })

  it('tells the writer who reported each story, and keeps who to tag through edits', async () => {
    await writeLinkedInPost('ethan', 'me', choose(1))
    expect(generateText.mock.calls[0][0].prompt).toMatch(/1\. Flour is up[^]*Reported by: Bakery News[^]*2\. An oven recall\.\nReported by: Oven Digest/)
    expect(findTags.mock.calls[0][0]).toEqual(['a', 'a', 'b'])
    await editLinkedInPost('ethan', 'run-1', 'me', edit('Mine'))
    expect((await getLinkedInPosts('ethan')).plan[0].posts.me!.tags).toEqual([bakery, oven])
  })

  it('keeps its story when the stories in the email change places', async () => {
    const both = run('run-1')
    const [flour] = both.overview.newsletter.items
    const eggs = { ...flour, title: 'Eggs are down', market: ['c'] }
    both.overview.newsletter.items = [flour, eggs]
    runs.splice(0, 1, both)
    generateText.mockResolvedValue(JSON.stringify({ stories: [1], paragraphs: ['First.'], image }))
    await writeLinkedInPost('ethan', 'me')
    both.overview.newsletter.items = [{ ...eggs, written: 2 }, { ...flour, written: 1 }] as unknown as (typeof flour)[]
    const { stories, plan } = await getLinkedInPosts('ethan')
    expect(stories[plan[0].posts.me!.story - 1]).toBe('Flour is up')
    expect(helpPages.mock.lastCall![0].items[0].title).toBe('Flour is up')
  })

  it('leaves out a story that was cut, and the others keep their numbers', async () => {
    const two = run('run-1')
    const [flour] = two.overview.newsletter.items
    runs.splice(0, 1, two)
    await writeLinkedInPost('ethan', 'me')
    Object.assign(two.overview.newsletter, { items: [{ ...flour, title: 'Eggs are down', written: 2 }], cut: [{ ...flour, written: 1, at: 0 }] })
    generateText.mockClear().mockResolvedValue(JSON.stringify({ stories: [1, 3], paragraphs: ['First.'], image }))
    expect((await getLinkedInPosts('ethan')).cut).toEqual([1])
    expect((await writeLinkedInPost('ethan', 'me')).post.story).toBe(3)
    const { prompt } = generateText.mock.calls[0][0]
    expect(prompt).not.toContain('Flour is up')
    expect(prompt).toMatch(/2\. Eggs are down[^]*3\. An oven recall/)
    await expect(writeLinkedInPost('ethan', 'me', choose(1))).rejects.toThrow('was cut')
  })

  it('leads with the story of a single-topic issue, without the opinion or notes kept with it', async () => {
    const week = run('run-1')
    Object.assign(week.overview.newsletter, { format: 'topic', issue: { headline: 'Why not build it?', intro: 'A question.', story: '## Day one\n\nIt took [a day](https://a.example).', nearby: '', sources: [], moment: 'PRIVATE PLAY', questions: ['PRIVATE QUESTION'], check: ['PRIVATE CHECK'], market: ['b'], writtenAt: 'w1' } })
    runs.splice(0, 1, week)
    generateText.mockResolvedValue(JSON.stringify({ stories: [1], paragraphs: ['First.'], image }))
    expect((await writeLinkedInPost('ethan', 'me')).post).toMatchObject({ story: 1, sources: [{ url: 'https://news.example/oven' }] })
    const { prompt } = generateText.mock.calls[0][0]
    expect(prompt).toMatch(/Why not build it\?\nA question\.\n\nITS POINTS:\n\n1\. Day one\nIt took a day\./)
    // The other news of the week isn't what this issue is about
    expect(prompt).not.toContain('Flour is up')
    expect(prompt).not.toMatch(/PRIVATE/)
    // Also after a synthesis that was run by hand
    runs.unshift({ ...run('run-2'), trigger: 'manual' } as (typeof runs)[number])
    draftOf.run = 'run-1'
    expect((await getLinkedInPosts('ethan')).plan[0].posts.me).toMatchObject({ story: 1 })
    draftOf.run = null
    runs.shift()
    // As a survey its stories have other numbers, so the post starts again
    Object.assign(week.overview.newsletter, { format: 'survey' })
    expect((await getLinkedInPosts('ethan')).plan[0].posts.me ?? null).toBeNull()
  })

  it('is about the article that leads the newsletter, whatever the week brought', async () => {
    const issue = { headline: 'Why not build it?', intro: 'A question.', story: '## Day one\n\nIt took a day.\n\n## Day two\n\nIt broke.', nearby: '', sources: [], moment: '', questions: [], market: [], writtenAt: 'w1' }
    lead.article = { id: 'article-1', createdAt: '2026-12-31T09:00:00Z', issue }
    Object.assign(rhythm, { every: 2, start: '2027-01-04', postDays: [2, 3] })
    vi.useFakeTimers({ now: new Date('2027-01-01T12:00:00Z'), toFake: ['Date'] })
    try {
      const { synthesisId, stories, plan } = await getLinkedInPosts('ethan')
      expect([synthesisId, stories]).toEqual(['article-1:topic-w1', ['Day one', 'Day two']])
      // From the week that its email goes out
      expect(plan.map((p) => p.date?.slice(0, 10))).toEqual(['2027-01-05', '2027-01-06', '2027-01-12', '2027-01-13'])
      // One that was published without an email: from the week it went on the page
      Object.assign(lead, { leads: false })
      web.saved = { page: { at: '2026-12-22T09:00:00Z', slug: 's' } }
      expect((await getLinkedInPosts('ethan')).plan[0].date?.slice(0, 10)).toBe('2026-12-22')
    } finally {
      vi.useRealTimers()
      web.saved = {}
      Object.assign(rhythm, { every: 1, start: '', postDays: [] })
    }
  })

  it('still opens a post saved before there were tags', async () => {
    await writeLinkedInPost('ethan', 'me')
    const [[key, value]] = store
    const saved = JSON.parse(value)
    delete saved.posts.me.tags
    // Nor several posts
    delete saved.more
    store.set(key, JSON.stringify(saved))
    expect((await getLinkedInPosts('ethan')).plan[0].posts.me).toMatchObject({ text: 'First.\n\nSecond?', tags: null })
  })

  it('offers a first comment with the link where the product fits, and keeps it out of the post', async () => {
    expect((await getLinkedInPosts('ethan')).comments).toEqual([null, null])
    helpPages.mockResolvedValue([{ name: 'Flour', url: 'https://acme.example/flour' }])
    await writeLinkedInPost('ethan', 'me')
    expect((await getLinkedInPosts('ethan')).comments).toEqual(['PRIVATE PITCH\n\nSee how it works: https://acme.example/flour', null])
    expect(JSON.stringify(generateText.mock.calls)).not.toMatch(/PITCH|acme.example/)
  })

  it('writes in the voice asked for and keeps both', async () => {
    await writeLinkedInPost('ethan', 'me')
    await writeLinkedInPost('ethan', 'company')
    expect(generateText.mock.calls.map(([c]) => /Write as "(I|we)"/.exec(c.system)![1])).toEqual(['I', 'we'])
    expect(Object.keys((await getLinkedInPosts('ethan')).plan[0].posts)).toEqual(['me', 'company'])
  })

  it("keeps edits, and doesn't show one person's post to another", async () => {
    await writeLinkedInPost('ethan', 'me')
    await editLinkedInPost('ethan', 'run-1', 'me', edit('Mine'))
    expect((await getLinkedInPosts('ethan')).plan[0].posts.me).toMatchObject({ text: 'Mine', image: { figure: '6%', line: 'l', credit: 'Bakery News' }, sources: [{ label: 'news.example' }] })
    expect((await getLinkedInPosts('taylor')).plan[0].posts).toEqual({})
  })

  it('writes about the story chosen, and remembers which one was suggested', async () => {
    expect((await getLinkedInPosts('ethan')).stories).toEqual(['Flour is up', 'An oven recall.'])
    await writeLinkedInPost('ethan', 'me')
    expect(generateText.mock.calls[0][0].prompt).not.toContain('AROUND STORY')
    // Even when the answer puts another story first
    expect(await writeLinkedInPost('ethan', 'me', choose(1))).toMatchObject({ post: { story: 1 }, suggested: 2 })
    expect(generateText.mock.calls[1][0].prompt).toContain('AROUND STORY 1.')
    expect((await getLinkedInPosts('ethan')).plan[0].suggested).toBe(2)
  })

  it('keeps the colour chosen for later posts, until the brand colour is picked again', async () => {
    await writeLinkedInPost('ethan', 'me')
    await editLinkedInPost('ethan', 'run-1', 'me', edit('T', '#141414'))
    runs.unshift(run('run-2'))
    expect((await writeLinkedInPost('ethan', 'me')).post.image.color).toBe('#141414')
    expect((await writeLinkedInPost('ethan', 'company')).post.image.color).toBeUndefined()
    await editLinkedInPost('ethan', 'run-2', 'me', edit('T'))
    expect((await getLinkedInPosts('ethan')).plan[0].posts.me!.image.color).toBeUndefined()
  })

  it('follows the saved strategy and words, and starts again when the newsletter is rewritten', async () => {
    store.set('communication_strategy', 'We never use puns.')
    store.set('preferred_wording', JSON.stringify({ spelling: 'british' }))
    await writeLinkedInPost('ethan', 'me')
    expect(generateText.mock.calls[0][0].system).toMatch(/never as a source[\s\S]*We never use puns\.[\s\S]*British spelling/)
    Object.assign(runs[0].overview as object, { newsletter: { ...run('run-1').overview.newsletter, rewrittenAt: '2026-12-23T10:00:00.000Z' } })
    expect((await getLinkedInPosts('ethan')).plan[0].posts).toEqual({})
    await expect(writeLinkedInPost('ethan', 'me', choose(1))).rejects.toThrow('newer newsletter')
  })

  describe('three a week, for an issue every 2 weeks', () => {
    beforeEach(() => void Object.assign(rhythm, { every: 2, start: '2027-01-04', postDays: [2, 3, 4] }))
    afterEach(() => void Object.assign(rhythm, { every: 1, start: '', postDays: [], theme: false, points: null }))
    const answer = (story: number, text: string) => generateText.mockResolvedValueOnce(JSON.stringify({ stories: [story], paragraphs: [text], image }))
    const written = async () => (await getLinkedInPosts('ethan')).plan.map(({ posts }) => posts.me?.text ?? null)

    it('has six, each with its day, and keeps them apart', async () => {
      const { plan } = await getLinkedInPosts('ethan')
      expect(plan.map(({ date }) => date?.slice(0, 10))).toEqual(['2027-01-05', '2027-01-06', '2027-01-07', '2027-01-12', '2027-01-13', '2027-01-14'])
      answer(2, 'Third')
      await writeLinkedInPost('ethan', 'me', undefined, 2)
      answer(1, 'First')
      await writeLinkedInPost('ethan', 'me')
      expect(await written()).toEqual(['First', null, 'Third', null, null, null])
      await editLinkedInPost('ethan', 'run-1', 'me', edit('Mine'), 2)
      expect(await written()).toEqual(['First', null, 'Mine', null, null, null])
      await expect(editLinkedInPost('ethan', 'run-1', 'me', edit('Lost'), 1)).rejects.toThrow('replaced')
      expect(await drawLinkedInImage('ethan', 'me', 1)).toBeNull()
      // Fewer days never hide one that was written
      rhythm.postDays = [2]
      expect(await written()).toEqual(['First', null, 'Mine'])
    })

    it('gives each day one of the points of the issue, in order', async () => {
      const heads = ['One', 'Two', 'Three', 'Four', 'Five', 'Six']
      const theme = run('run-1')
      const sources = [{ id: 'b', url: 'https://news.example/oven', label: 'news.example', title: 'Oven', full: true }]
      const issue = { headline: 'Build or buy?', intro: 'A question.', story: heads.map((h, i) => `## ${h}\n\n${i === 1 ? 'See [this](https://news.example/oven).' : `Fact ${h}.`}`).join('\n\n'), nearby: '', moment: '', market: ['a', 'b'], sources, writtenAt: 'w' }
      Object.assign(theme.overview.newsletter, { format: 'topic', issue })
      runs.splice(0, 1, theme)
      const { points, stories, plan } = await getLinkedInPosts('ethan')
      expect([points, stories, plan.map((p) => p.suggested)]).toEqual([true, heads, [1, 2, 3, 4, 5, 6]])
      // Whatever numbers the answer names
      answer(5, 'The second point')
      expect((await writeLinkedInPost('ethan', 'me', undefined, 1)).post).toMatchObject({ story: 2, tags: [oven] })
      expect(generateText.mock.lastCall![0].prompt).toContain('BUILD THE POST AROUND POINT 2.')
      expect(publicLinks.mock.lastCall![0].also).toEqual([{ text: '', market: ['b'] }])
      // Two points for six days: each is told from another side
      issue.story = '## One\n\nA\n\n## Two\n\nB'
      expect((await getLinkedInPosts('ethan')).plan.map((p) => p.suggested)).toEqual([1, 2, 1, 2, 1, 2])
    })

    it('has as many posts as someone chose points, with no day for those after the last one', async () => {
      const days = async () => (await getLinkedInPosts('ethan')).plan.map(({ date }) => date?.slice(8, 10) ?? null)
      Object.assign(rhythm, { theme: true, points: 4 })
      // A survey has no points
      expect(await days()).toHaveLength(6)
      const theme = run('run-1')
      Object.assign(theme.overview.newsletter, { format: 'topic', issue: { headline: 'H', intro: '', story: '## One\n\nA\n\n## Two\n\nB', nearby: '', moment: '', market: ['a'], sources: [], writtenAt: 'w' } })
      runs.splice(0, 1, theme)
      expect(await days()).toEqual(['05', '06', '07', '12'])
      rhythm.points = 8
      expect(await days()).toEqual(['05', '06', '07', '12', '13', '14', null, null])
      // Fewer never hide one that was written
      answer(1, 'Third')
      await writeLinkedInPost('ethan', 'me', undefined, 2)
      rhythm.points = 1
      expect(await written()).toEqual([null, null, 'Third'])
    })

    it('can be put in another order, and each post moves with its point', async () => {
      const theme = run('run-1')
      const story = (...heads: string[]) => heads.map((h) => `## ${h}\n\nFact ${h}.`).join('\n\n')
      const issue = { headline: 'Build or buy?', intro: 'A question.', story: story('1', '2', '3', '4', '5', '6'), nearby: '', moment: '', market: ['a'], sources: [], writtenAt: 'w' }
      Object.assign(theme.overview.newsletter, { format: 'topic', issue })
      runs.splice(0, 1, theme)
      const id = (await getLinkedInPosts('ethan')).synthesisId!
      const takes = async () => (await getLinkedInPosts('ethan')).plan.map((p) => p.suggested)
      await moveLinkedInPost('ethan', id, 5, 3)
      expect(await takes()).toEqual([1, 2, 3, 6, 4, 5])
      // The days stay, and nothing counts as written
      expect((await getLinkedInPosts('ethan')).plan.map((p) => p.date?.slice(8, 10))).toEqual(['05', '06', '07', '12', '13', '14'])
      rhythm.postDays = [2]
      expect(await takes()).toEqual([1, 2])
      rhythm.postDays = [2, 3, 4]
      // Without a choice, it is about the point that was moved there
      answer(1, 'About six')
      expect((await writeLinkedInPost('ethan', 'me', undefined, 3)).post.story).toBe(6)
      expect(await takes()).toEqual([1, 2, 3, 6, 4, 5])
      await moveLinkedInPost('ethan', id, 3, 0)
      expect(await takes()).toEqual([6, 1, 2, 3, 4, 5])
      expect(await written()).toEqual(['About six', null, null, null, null, null])
      // A page that was open from before the move can't write over another post
      await expect(editLinkedInPost('ethan', id, 'me', { ...edit('Lost'), title: '1' })).rejects.toThrow('replaced')
      await editLinkedInPost('ethan', id, 'me', { ...edit('Mine'), title: '6' })
      // A new name takes the place that is free, and each point still has a post
      issue.story = story('1', '2', '3', 'New', '5', '6')
      expect(await takes()).toEqual([6, 1, 2, 3, 4, 5])
      issue.story = story('1', '2')
      expect((await takes()).slice(1, 3)).toEqual([1, 2])
      await expect(moveLinkedInPost('ethan', id, 0, 9)).rejects.toThrow('Reload')
      await expect(moveLinkedInPost('ethan', 'older', 0, 1)).rejects.toThrow('newer newsletter')
    })

    it('can be put in another order while points are shared', async () => {
      const theme = run('run-1')
      const issue = { headline: 'Build or buy?', intro: 'A question.', story: '## One\n\nA\n\n## Two\n\nB\n\n## Three\n\nC', nearby: '', moment: '', market: ['a'], sources: [], writtenAt: 'w' }
      Object.assign(theme.overview.newsletter, { format: 'topic', issue })
      runs.splice(0, 1, theme)
      const id = (await getLinkedInPosts('ethan')).synthesisId!
      const takes = async () => (await getLinkedInPosts('ethan')).plan.map((p) => p.suggested)
      await moveLinkedInPost('ethan', id, 5, 3)
      expect(await takes()).toEqual([1, 2, 3, 3, 1, 2])
      // Headings that are added later get the posts that were shared
      issue.story += '\n\n## Four\n\nD\n\n## Five\n\nE\n\n## Six\n\nF'
      expect(await takes()).toEqual([1, 2, 3, 4, 5, 6])
    })

    it('keeps a post with its point when points are added, moved or renamed', async () => {
      const theme = run('run-1')
      const story = (...heads: string[]) => heads.map((h) => `## ${h}\n\nFact ${h}.`).join('\n\n')
      const issue = { headline: 'Build or buy?', intro: 'A question.', story: story('One', 'Two'), nearby: '', moment: '', market: ['a'], sources: [], writtenAt: 'w' }
      Object.assign(theme.overview.newsletter, { format: 'topic', issue })
      runs.splice(0, 1, theme)
      answer(1, 'About one')
      await writeLinkedInPost('ethan', 'me')
      const about = async () => (await getLinkedInPosts('ethan')).plan[0].posts.me!.story
      expect(await about()).toBe(1)
      issue.story = story('New', 'Two', 'One')
      expect(await about()).toBe(3)
      // The post stays, and can be edited and written again
      issue.story = story('New', 'Two')
      expect(await about()).toBe(0)
      await editLinkedInPost('ethan', (await getLinkedInPosts('ethan')).synthesisId!, 'me', edit('Mine'))
      expect((await getLinkedInPosts('ethan')).plan[0].posts.me).toMatchObject({ text: 'Mine', title: 'One' })
      answer(1, 'About the new one')
      expect((await writeLinkedInPost('ethan', 'me')).post).toMatchObject({ story: 1, title: 'New' })
    })

    it('tells each story once before any twice, and knows what the earlier posts said', async () => {
      answer(2, 'About the oven')
      await writeLinkedInPost('ethan', 'me')
      answer(1, 'About flour')
      await writeLinkedInPost('ethan', 'me', undefined, 1)
      expect(generateText.mock.calls[1][0].prompt).not.toContain('2. An oven recall')
      expect(generateText.mock.calls[1][0].prompt).toMatch(/EARLIER POSTS:\s+About the oven/)
      // A story that has a post is refused while another has none
      answer(2, 'The oven again')
      await expect(writeLinkedInPost('ethan', 'me', undefined, 1)).rejects.toThrow('named no story')
      answer(2, 'The oven, differently')
      expect((await writeLinkedInPost('ethan', 'me', undefined, 2)).post.story).toBe(2)
      expect(generateText.mock.lastCall![0].prompt).toMatch(/1\. Flour is up[^]*2\. An oven recall[^]*About the oven[^]*About flour/)
      // The other voice has its own
      answer(2, 'We, the oven')
      await writeLinkedInPost('ethan', 'company')
      expect(generateText.mock.lastCall![0].prompt).not.toContain('EARLIER POSTS')
    })
  })

  it('refuses a story that is not in the current newsletter', async () => {
    await expect(writeLinkedInPost('ethan', 'me', choose(1, 'run-0'))).rejects.toThrow('newer newsletter')
    await expect(writeLinkedInPost('ethan', 'me', choose(3))).rejects.toThrow('newer newsletter')
    expect(generateText).not.toHaveBeenCalled()
  })

  describe('leading readers to the issue', () => {
    afterEach(() => {
      Object.assign(web, { page: { on: false, address: '' }, saved: {} })
      rhythm.series = []
    })
    const series = { id: 'money', name: 'Finance', about: '', icon: 'coins', color: '#ffcc00' }
    const theme = (series?: string) => {
      const next = run('run-1')
      Object.assign(next.overview.newsletter, { format: 'topic', issue: { headline: 'Build or buy?', intro: 'I', story: '## One\n\nA\n\n## Two\n\nB', nearby: '', moment: '', market: ['a'], sources: [], writtenAt: 'w', series } })
      runs.splice(0, 1, next)
    }
    const system = () => generateText.mock.lastCall![0].system

    it('gives a first comment with its address, once it has one', async () => {
      theme()
      const link = async () => (await getLinkedInPosts('ethan')).issueLink
      expect(await link()).toBeNull()
      expect((await writeLinkedInPost('ethan', 'me')).post).not.toHaveProperty('linked')
      expect(system()).toContain("don't mention the newsletter")

      web.page = { on: true, address: 'https://acme.example/news' }
      expect(await link()).toEqual({ comment: null, from: null })
      expect((await writeLinkedInPost('ethan', 'me')).post.linked).toBe(true)
      expect(system()).toContain('one of 2 points')

      const page = { slug: '2027-01-05-build', headline: 'Build, or buy?', at: '2020-01-01T00:00:00Z' }
      web.saved = { page }
      expect(await link()).toEqual({ comment: 'This is one of 2 points in \u201cBuild, or buy?\u201d. Read them all:\nhttps://acme.example/news/2027-01-05-build\n\nGet the next one by email:\nhttps://acme.example/news', from: null })
      web.saved = { page: { ...page, at: '2999-01-01T00:00:00Z' } }
      expect((await link())!.from).toBe('2999-01-01T00:00:00Z')
      // Someone took it off the page
      web.saved = { off: true }
      expect(await link()).toBeNull()
    })

    it('has the colour of its series, whatever was picked for an earlier issue', async () => {
      await writeLinkedInPost('ethan', 'me')
      await editLinkedInPost('ethan', 'run-1', 'me', { ...edit('Mine'), color: '#ffffff' })
      rhythm.series = [series]
      theme('money')
      expect(await getLinkedInPosts('ethan')).toMatchObject({ series: 'Finance', brandColor: '#ffcc00' })
      expect((await writeLinkedInPost('ethan', 'me')).post.image.color).toBeUndefined()
      expect(await drawLinkedInImage('ethan', 'me')).not.toBeNull()
      // Within the issue, the pick stays
      await editLinkedInPost('ethan', (await getLinkedInPosts('ethan')).synthesisId!, 'me', { ...edit('Mine'), color: '#141414' })
      expect((await writeLinkedInPost('ethan', 'me')).post.image.color).toBe('#141414')
      theme('gone')
      expect(await getLinkedInPosts('ethan')).toMatchObject({ series: null, brandColor: '#4f46e5' })
    })
  })

  it('draws a PNG card, also when the logo is broken', async () => {
    expect(await drawLinkedInImage('ethan', 'me')).toBeNull()
    await writeLinkedInPost('ethan', 'me')
    const size = async () => {
      const png = Buffer.from((await drawLinkedInImage('ethan', 'me'))!)
      return [png.toString('latin1', 1, 4), png.readUInt32BE(16), png.readUInt32BE(20)]
    }
    expect(await size()).toEqual(['PNG', 1080, 1350])
    vi.spyOn(console, 'error').mockImplementation(() => {})
    getEmailLogo.mockResolvedValue({ type: 'image/png', bytes: Buffer.from('not an image') })
    expect(await size()).toEqual(['PNG', 1080, 1350])
  })

  it('starts again with the next newsletter', async () => {
    await writeLinkedInPost('ethan', 'me')
    runs.unshift(run('run-2'))
    expect(await getLinkedInPosts('ethan')).toMatchObject({ synthesisId: 'run-2', plan: [{ date: null, posts: {} }] })
    await writeLinkedInPost('ethan', 'company')
    expect(Object.keys((await getLinkedInPosts('ethan')).plan[0].posts)).toEqual(['company'])
    await expect(editLinkedInPost('ethan', 'run-1', 'me', edit('Late'))).rejects.toThrow('replaced')
  })

  it('saves nothing when the answer is unusable or there is no newsletter', async () => {
    generateText.mockResolvedValue('Sorry, no.')
    await expect(writeLinkedInPost('ethan', 'me')).rejects.toThrow()
    runs.length = 0
    await expect(writeLinkedInPost('ethan', 'me')).rejects.toThrow("isn't a newsletter yet")
    expect(store.size).toBe(0)
  })
})
