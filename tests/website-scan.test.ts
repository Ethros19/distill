import { beforeEach, describe, expect, it, vi } from 'vitest'

const { store, generateText } = vi.hoisted(() => ({ store: new Map<string, string>(), generateText: vi.fn() }))

vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({ from: () => ({ where: async () => [...store].map(([key, value]) => ({ key, value })) }) }),
    insert: () => ({
      values: ({ key, value }: { key: string; value: string }) => ({ onConflictDoUpdate: async () => void store.set(key, value) }),
    }),
  },
}))
vi.mock('@/lib/llm/provider-factory', () => ({ getLLMProviderAsync: async () => ({ generateText }) }))

import { WebsiteScanError, clearProposal, getWebsiteScan, parseWebsite, pickLinks, scanWebsite } from '@/lib/website-scan'

const text = 'We make planning software for bakeries. '.repeat(10)
let pages: Record<string, string>

function serve() {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const html = pages[new URL(url).pathname]
    return { ok: Boolean(html), url, headers: new Headers({ 'content-type': 'text/html' }), text: async () => html ?? '' }
  }))
}

beforeEach(() => {
  store.clear()
  store.set('product_context', 'Old description')
  generateText.mockReset().mockResolvedValue(JSON.stringify({ changes: ['Orders are now available'], description: 'New '.repeat(20) }))
  pages = { '/': `<p>${text}</p><a href="platform.html">Platform</a>`, '/platform.html': `<p>Orders. ${text}</p>` }
  serve()
})

describe('parseWebsite', () => {
  it('accepts an address without https', () => {
    expect(parseWebsite(' example.com ').toString()).toBe('https://example.com/')
  })
  it.each(['', 'localhost', 'http://127.0.0.1', 'http://169.254.169.254/x', 'http://[::1]/', 'http://db.internal', 'https://example.com:8080', 'file:///etc/passwd', 'https://user@example.com'])(
    'refuses %s', (address) => expect(() => parseWebsite(address)).toThrow(WebsiteScanError),
  )
})

it('picks product pages on the same site first, and skips the rest', () => {
  const html = ['team.html', 'roadmap.html', '/privacy', 'https://app.example.com/', 'https://other.com/features', 'mailto:a@b.co', '#top', 'https://www.example.com/pricing?x=1']
    .map((href) => `<a class="x" href="${href}">x</a>`).join('')
  expect(pickLinks(html, new URL('https://example.com/'))).toEqual([
    'https://example.com/roadmap.html', 'https://www.example.com/pricing', 'https://example.com/team.html',
  ])
})

describe('scanWebsite', () => {
  it('proposes a change without applying it', async () => {
    const state = await scanWebsite({ website: 'example.com', force: true })
    expect(state).toMatchObject({ pages: 2, proposal: { changes: ['Orders are now available'] } })
    expect(generateText.mock.calls[0][0].prompt).toContain('Orders.')
    expect(store.get('product_context')).toBe('Old description')
  })

  it('does nothing weekly until a website is set, or while the site is unchanged', async () => {
    expect(await scanWebsite()).toBeNull()
    await scanWebsite({ website: 'example.com' })
    await clearProposal()
    expect((await scanWebsite())?.proposal).toBeUndefined()
    expect(generateText).toHaveBeenCalledTimes(1)
    pages['/'] += '<p>Now with invoicing</p>'
    expect((await scanWebsite())?.proposal).toBeDefined()
  })

  it('proposes nothing when nothing real changed', async () => {
    generateText.mockResolvedValue(JSON.stringify({ changes: [], description: 'Same '.repeat(20) }))
    expect((await scanWebsite({ website: 'example.com', force: true }))?.proposal).toBeUndefined()
  })

  it('keeps the waiting proposal when the site is down', async () => {
    await scanWebsite({ website: 'example.com' })
    pages = {}
    await expect(scanWebsite()).rejects.toThrow("Couldn't open example.com")
    const { state } = await getWebsiteScan()
    expect(state?.proposal).toBeDefined()
    expect(state?.error).toContain("Couldn't open")
  })
})

describe('product pages', () => {
  const described = 'We make ovens. '.repeat(5) + '\n\nBaking\n- Timers \u2713\n- Steam \u2717\nOrders\n- Quotes \u2713'
  const answers = (description: object, links: object) => generateText.mockReset().mockResolvedValueOnce(JSON.stringify(description)).mockResolvedValueOnce(JSON.stringify(links))
  const same = { changes: [], description: described }
  const scan = async (force = true) => (await scanWebsite({ website: 'example.com', force }))!
  beforeEach(() => {
    store.set('product_context', described)
    pages['/orders'] = `<p>Quotes. ${text}</p>`
    pages['/'] += '<a href="/orders">Orders</a>'
  })

  it('suggests real pages for released features, by number, without the front page', async () => {
    // Pages: 1 platform.html, 2 orders. Topics: 1 Baking, 2 Baking: Timers, 3 Orders, 4 Orders: Quotes
    answers(same, { links: [{ topic: 1, place: 1 }, { topic: 2, place: 1 }, { topic: 3, place: 2 }, { topic: 4, place: 9 }, { topic: 9, place: 1 }] })
    const { proposal } = await scan()
    expect(proposal).toEqual({ changes: [], links: [{ name: 'Baking', url: 'https://example.com/platform.html' }, { name: 'Orders', url: 'https://example.com/orders' }] })
    const { prompt } = generateText.mock.calls[1][0]
    expect(prompt).toContain('2. Baking: Timers')
    expect(prompt).not.toMatch(/Steam|https:\/\/example.com\/\n/)
    expect(store.has('product_links')).toBe(false)
  })

  it('asks only about topics without a working page, and weekly not about ones already answered', async () => {
    store.set('product_links', JSON.stringify([{ name: 'baking', url: 'https://example.com/b' }, { name: 'Orders', url: 'https://example.com/old', gone: true }]))
    answers(same, { links: [{ topic: 2, place: 2 }] })
    expect((await scan()).proposal?.links).toEqual([{ name: 'Orders', url: 'https://example.com/orders' }])
    expect(generateText.mock.calls[1][0].prompt).toContain('1. Baking: Timers\n2. Orders\n')
    await clearProposal()
    pages['/'] += '<p>New</p>'
    answers(same, { links: [{ topic: 2, place: 2 }] })
    expect((await scan(false)).proposal).toBeUndefined()
    answers(same, { links: [{ topic: 2, place: 2 }] })
    expect((await scan()).proposal?.links).toHaveLength(1)
  })

  it('can link to a section of a page, but not to a menu that is on all of them', async () => {
    const menu = '<div id="menu"><h2>Menu</h2>Everything we make, from ovens to timers and more</div>'
    pages = Object.fromEntries(Object.entries(pages).map(([path, html]) => [path, menu + html]))
    pages['/platform.html'] += '<section class="x" id="timers"><h2>Timers</h2><p>Know to the second when each loaf is done.</p></section><div id="empty"></div>'
    answers(same, { links: [{ topic: 1, place: 1 }, { topic: 2, place: 2 }] })
    expect((await scan()).proposal?.links?.map((l) => l.url)).toEqual(['https://example.com/platform.html', 'https://example.com/platform.html#timers'])
    expect(generateText.mock.calls[1][0].prompt).not.toMatch(/#menu|#empty/)
  })

  it('keeps the new description when matching pages fails, and says so', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    generateText.mockReset().mockResolvedValueOnce(JSON.stringify({ changes: ['x'], description: described })).mockResolvedValueOnce('no')
    expect(await scan()).toMatchObject({ linksFailed: true, proposal: { changes: ['x'], text: described } })
  })
})
