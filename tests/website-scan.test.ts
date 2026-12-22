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
