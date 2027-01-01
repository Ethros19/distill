import { beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db', () => ({ db: {} }))

import { renderNewsletter } from '@/lib/digest'
import { EmailDesignSchema } from '@/lib/email-design'
import { asNewsletter } from '@/lib/article-store'
import { toIssueFile } from '@/lib/issue-file'
import { drawCard } from '@/lib/linkedin-card'
import { linkedInSystemPrompt } from '@/lib/llm/linkedin-prompt'
import { seriesChoiceRules, seriesRules } from '@/lib/llm/topic-prompt'
import { renderArchive, renderIssue, renderPage, type NewsView } from '@/lib/news-html'
import { PageSettingsSchema, applyEdit, type IssueEdit, type PublishedIssue } from '@/lib/newsletter-page'
import { inTurn, seriesOptions, type Series } from '@/lib/series'
import { drawIcon } from '@/lib/story-graphic-card'
import { iconPath, readGraphicFile, seriesMark } from '@/lib/story-pictures'
import type { TopicIssue } from '@/lib/topic-issue'
import { parseIdeas } from '@/lib/topic-writer'

const series = (id: string, patch: Partial<Series> = {}): Series => ({ id, name: `The ${id}`, about: `about ${id}`, icon: 'coins', color: null, ...patch })
const all = [series('money', { color: '#ffcc00' }), series('news', { name: 'News & <views>' }), series('tech')]
const design = EmailDesignSchema.parse({ look: { color: '#112233' }, newsletter: { series: all } })
const issue: TopicIssue = { headline: 'H', preview: '', intro: 'I', story: '## One\n\nA', nearby: '', moment: '', links: '', signoff: '', topic: 'T', series: 'money', questions: [], market: [], sources: [], check: [], by: 'distill', writtenAt: 'w', savedAt: 's' }

beforeAll(() => vi.stubEnv('BETTER_AUTH_SECRET', 'test-only'))

describe('series', () => {
  it('takes turns: a new one first, then the one that waited longest', () => {
    const order = (used: string[]) => inTurn(all, used).map((s) => s.id)
    expect(order([])).toEqual(['money', 'news', 'tech'])
    expect(order(['money'])).toEqual(['news', 'tech', 'money'])
    expect(order(['tech', 'money', 'tech', 'news', 'money'])).toEqual(['news', 'money', 'tech'])
    // One that was taken out of the settings doesn't count
    expect(order(['gone', 'news'])).toEqual(['money', 'tech', 'news'])
  })

  it('asks for ideas in each, and knows which each idea is for', () => {
    expect(seriesChoiceRules([])).toBe('')
    expect(seriesRules()).toBe('')
    expect(seriesChoiceRules(all)).toContain('1. The money: about money\n2. News & <views>: about news\n3. The tech: about tech')
    expect(seriesRules(all[0])).toContain('The money, which is about about money')
    const answer = (...n: unknown[]) => JSON.stringify({ topics: n.map((series, i) => ({ topic: `T${i}`, why: 'W', series, articles: [1] })) })
    const ideas = (given: string[], ...n: unknown[]) => parseIdeas(answer(...n), [{ id: 'a' }], 4, given).map((i) => i.series)
    expect(ideas(['money', 'news', 'tech'], 1, 3, 2, 3, 1, 2)).toEqual(['money', 'tech', 'news', 'tech', 'money', 'news'])
    // A number that is missing or makes no sense never drops the idea
    expect(ideas(['money', 'news'], undefined, 9, 'x', 0)).toEqual([undefined, undefined, undefined, undefined])
    expect(ideas(['news'], undefined, 7)).toEqual(['news', 'news'])
    expect(ideas([], 1)).toEqual([undefined])
  })

  it('has its own colour, or the company\'s', () => {
    expect(seriesOptions(design).map((s) => [s.color, s.ink])).toEqual([['#ffcc00', '#141414'], ['#112233', '#ffffff'], ['#112233', '#ffffff']])
    const mark = seriesMark(issue, design, 'https://d.example')!
    expect(mark).toMatchObject({ name: 'The money', color: '#ffcc00' })
    expect(readGraphicFile(mark.icon!.split('/').at(-1)!)).toEqual({ icon: 'coins', color: '#ffcc00' })
    expect(seriesMark({ series: 'gone' }, design, '')).toBeUndefined()
    expect(seriesMark({}, design, '')).toBeUndefined()
    // Only Distill can make one
    expect(readGraphicFile(iconPath('coins', '#ffcc00')!.split('/').at(-1)!.replace('.', 'A.'))).toBeNull()
  })

  it('draws the icon', async () => {
    const png = Buffer.from(await drawIcon('coins', '#ffcc00'))
    expect([png.toString('latin1', 1, 4), png.readUInt32BE(16)]).toEqual(['PNG', 132])
  })

  it('shows above the headline of the email', () => {
    const html = (id: string | undefined) => renderNewsletter({ newsletter: asNewsletter({ ...issue, series: id }), periodStart: new Date(), periodEnd: new Date(), links: new Map(), series: seriesMark({ series: id }, design, 'https://d.example') }, design, {})
    expect(html('money')).toMatch(/src="https:\/\/d\.example\/email-graphic\/[^"]+" alt=""[^]*The money<\/td>[^]*<h1/)
    expect(html('news')).toContain('News &amp; &lt;views&gt;')
    expect(html(undefined)).not.toContain('email-graphic')
  })

  describe('on the web page', () => {
    const view: NewsView = { page: PageSettingsSchema.parse({ on: true }), base: 'https://acme.example/news', name: 'Weekly', company: 'Acme', every: 2, look: design.look, logo: null, photo: null }
    const mark = { name: 'News & <views>', color: '#112233', icon: '/email-graphic/x.png' }
    const published = (slug: string, patch: Partial<PublishedIssue> = {}): PublishedIssue => ({ slug, at: '2027-01-05T14:00:00Z', headline: slug, intro: 'I', items: [], also: [], topic: { story: '## One\n\nA', nearby: '', moment: '', links: '', signoff: '' }, read: { count: 0, headlines: [] }, ...patch })
    const issues = [published('new', { series: mark }), published('old', { series: mark }), published('plain')]
    const shown = '<img src="https://acme.example/news/email-graphic/x.png" alt="" width="44" height="44">News &amp; &lt;views&gt;'

    it('shows on the issue and wherever issues are listed', () => {
      expect(renderIssue(view, issues[0], issues)).toContain(`<p class="series">${shown}</p>`)
      expect(renderPage(view, issues).split(shown)).toHaveLength(3)
      expect(renderArchive(view, issues).split(shown)).toHaveLength(3)
      expect(renderIssue(view, issues[2], [])).not.toContain('class="series"')
    })

    it('stays when someone corrects the issue', () => {
      const edit = { headline: 'Better', intro: 'I', correction: '', take: '', items: [], also: [], headlines: [], topic: { story: '## One\n\nB', nearby: '', moment: '', links: '', signoff: '', takeHeading: '', picture: true } } satisfies IssueEdit
      expect(applyEdit(issues[0], edit)).toMatchObject({ headline: 'Better', series: mark })
      expect(applyEdit(issues[2], edit)).not.toHaveProperty('series')
    })
  })

  it('goes along in a saved file', async () => {
    const { topic, ...rest } = issue
    const file = (id?: string) => toIssueFile({ words: { headline: rest.headline, preview: '', intro: 'I', story: rest.story, nearby: '', moment: '', links: '', signoff: '' }, topic, series: id, take: '', takeHeading: '' }, async () => '')
    expect((await file('money')).series).toBe('money')
    expect(await file()).not.toHaveProperty('series')
  })

  it('is at the top of a LinkedIn card', async () => {
    const card = { figure: '', line: 'A line', credit: '', color: '#ffcc00' }
    const plain = Buffer.from(await drawCard(card))
    const marked = Buffer.from(await drawCard({ ...card, series: { name: 'The money', icon: 'coins' } }))
    expect(marked.readUInt32BE(20)).toBe(1350)
    expect(marked.equals(plain)).toBe(false)
  })
})

describe('a LinkedIn post that leads to the issue', () => {
  it('says where the rest is only when readers can open it', () => {
    expect(linkedInSystemPrompt('me')).toContain("don't mention the newsletter")
    expect(linkedInSystemPrompt('me')).not.toContain('first comment')
    expect(linkedInSystemPrompt('me', 6)).toContain('one of 6 points')
    expect(linkedInSystemPrompt('me', 6)).not.toContain("don't mention the newsletter")
    expect(linkedInSystemPrompt('company', 0)).toContain('the link is in the first comment')
  })
})
