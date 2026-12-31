import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { rows } = vi.hoisted(() => ({ rows: [] as object[] }))
vi.mock('@/lib/db', () => ({ db: { select: () => ({ from: () => ({ where: async () => rows }) }) } }))

import { creditLine, findTags, uniqueTags, type Tag } from '@/lib/who-to-tag'

const pages = new Map<string, string | Response>()
const fetched: string[] = []
const article = (feedUrl: string, contributor = 'Feed name') => rows.push({ id: String(rows.length), source: 'rss', contributor, feedUrl, content: '' })
const html = (name: string, body: string) => `<meta property="og:site_name" content="${name}"/>${body}`
const link = (path: string) => `<a href="https://www.linkedin.com/${path}">x</a>`
const byline = (author: unknown, more: object[] = []) => `<script type="application/ld+json">${JSON.stringify({ '@graph': [{ '@type': 'NewsArticle', author }, ...more] })}</script>`
const tags = async () => (await findTags(rows.map((_, i) => String(i)))).get('0')!

beforeEach(() => {
  rows.length = 0
  fetched.length = 0
  pages.clear()
  vi.stubGlobal('fetch', async (url: URL | string) => {
    fetched.push(String(url))
    const page = pages.get(String(url))
    if (page === undefined) throw new Error('down')
    return typeof page === 'string' ? new Response(page, { headers: { 'content-type': 'text/html' } }) : page
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('who to tag', () => {
  it("finds the publication's page and its writer's profile", async () => {
    article('https://news.bakers.example.com/a')
    pages.set('https://news.bakers.example.com/a', html('Bakers &amp; Co', link('company/bread-facts') + link('company/bakers-official/posts/?x=1') + link('in/someone-else') + link('in/ren%C3%A9e-flour-12b') + byline([{ '@type': 'Person', name: 'Renée Flour' }])))
    expect(await tags()).toEqual([
      { name: 'Bakers & Co', kind: 'page', found: true, url: 'https://www.linkedin.com/company/bakers-official/' },
      { name: 'Renée Flour', kind: 'person', at: 'Bakers & Co', found: true, url: 'https://www.linkedin.com/in/ren%C3%A9e-flour-12b/' },
    ])
  })

  it('offers a search when a page only links to the company it is about, or belongs to the site that hosts it', async () => {
    article('https://bakers.substack.com/a')
    pages.set('https://bakers.substack.com/a', html('The Oven', link('company/acme') + link('company/substack')))
    pages.set('https://bakers.substack.com/', html('The Oven', link('company/substack') + link('company/other')))
    expect(await tags()).toEqual([{ name: 'The Oven', kind: 'page', found: false, url: 'https://www.linkedin.com/search/results/companies/?keywords=The%20Oven' }])
  })

  it('accepts a page under another name when the whole site shows that one', async () => {
    article('https://bakers.example.com/a')
    pages.set('https://bakers.example.com/a', html('Bakers', link('company/1723899') + link('company/acme')))
    pages.set('https://bakers.example.com/', html('Bakers', link('company/1723899')))
    expect((await tags())[0]).toMatchObject({ found: true, url: 'https://www.linkedin.com/company/1723899/' })
  })

  it('follows a pointer to the writer, and leaves out anything that is not a person', async () => {
    article('https://bakers.example.com/a')
    pages.set('https://bakers.example.com/a', html('Bakers', link('company/bakers') + '<meta name="author" content="Editorial Team"><meta property="article:author" content="https://bakers.example.com/jo">' + byline({ '@id': '#jo' }, [{ '@type': 'Person', '@id': '#jo', name: 'Jo Crumb', sameAs: ['https://linkedin.com/in/crumbly'] }])))
    expect((await tags()).slice(1)).toEqual([{ name: 'Jo Crumb', kind: 'person', at: 'Bakers', found: true, url: 'https://www.linkedin.com/in/crumbly/' }])
  })

  it('uses the feed name when the article cannot be opened, and never follows it to a private address', async () => {
    article('https://bakers.example.com/a', 'Bakers Weekly')
    pages.set('https://bakers.example.com/a', new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest' } }))
    expect(await tags()).toEqual([expect.objectContaining({ name: 'Bakers Weekly', found: false })])
    expect(fetched).toEqual(['https://bakers.example.com/a'])
  })

  it('names the writer of a LinkedIn article without opening LinkedIn, and nobody from anything private', async () => {
    rows.push({ id: '0', source: 'linkedin', contributor: 'LinkedIn notification', feedUrl: 'https://www.linkedin.com/pulse/rolls-jo-crumb-x1/', content: 'Rolls\n\nBy Jo Crumb\n\nText' })
    rows.push({ id: '1', source: 'granola', contributor: 'Customer Name', feedUrl: 'https://notes.example/1', content: 'By Customer Name' })
    const found = await findTags(['0', '1'])
    expect(found.get('0')).toEqual([expect.objectContaining({ name: 'Jo Crumb', kind: 'person', found: false })])
    expect(found.get('1')).toEqual([])
    expect(fetched).toEqual([])
  })

  it('lists each once, and says who wrote for whom', () => {
    const page = (found: boolean): Tag => ({ name: 'Bakers', kind: 'page', found, url: found ? 'page' : 'search' })
    const all: Tag[] = [page(false), { name: 'Jo Crumb', kind: 'person', at: 'Bakers', found: false, url: 's' }, page(true), { name: 'Al Rye', kind: 'person', found: false, url: 's' }]
    expect(uniqueTags(all).map((t) => t.url)).toEqual(['page', 's', 's'])
    expect(creditLine(all)).toBe('Bakers (written by Jo Crumb); Al Rye')
  })
})
