import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const { store } = vi.hoisted(() => ({ store: new Map<string, string>() }))
vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({ from: () => ({ where: async () => [...store].map(([key, value]) => ({ key, value })) }) }),
    insert: () => ({ values: ({ key, value }: { key: string; value: string }) => ({ onConflictDoUpdate: async () => void store.set(key, value) }) }),
  },
}))

import { PUT } from '@/app/api/settings/product-context/links/route'
import { liveTopics } from '@/lib/live-features'
import { linkFor, readLinks } from '@/lib/product-links'
import { checkPage, getProductLinks, helpPages, recheckProductLinks } from '@/lib/product-pages'

let site: Record<string, number | string>
beforeEach(() => {
  store.clear()
  site = {}
  vi.stubGlobal('fetch', vi.fn(async (address: string) => {
    const answer = site[new URL(address).pathname] ?? 200
    if (answer === 0) throw new Error('timeout')
    return { status: typeof answer === 'number' ? answer : 200, url: typeof answer === 'string' ? answer : address, body: null }
  }))
})

const put = (links: unknown) => PUT(new NextRequest('https://d.example/api', { method: 'PUT', body: JSON.stringify({ links }) }))

it('names each area with something released, then its features', () => {
  expect(liveTopics('Baking\n- Timers \u2713\n- Lids \u2713\nPlans\n- Steam \u2717')).toEqual(['Baking', 'Baking: Timers', 'Baking: Lids'])
})

describe('linkFor', () => {
  const links = [{ name: 'Baking', url: 'area' }, { name: 'baking: timers', url: 'own' }, { name: 'Orders', url: 'gone', gone: true }]
  it('prefers the feature\u2019s own page, then its area\u2019s, and never one that has gone', () => {
    const url = (...features: string[]) => linkFor(features, links)?.url
    expect([url('Baking: Lids'), url('Baking: Lids', 'Baking: Timers'), url('Orders: Quotes'), url('Bakingware: Tins')]).toEqual(['area', 'own', undefined, undefined])
  })
  it('ignores a broken list', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect([readLinks('nope'), readLinks('{}'), readLinks('[1,null]'), readLinks(undefined)]).toEqual([[], [], [], []])
  })
})

it('tells a page that has gone from a site that is down or refuses robots', async () => {
  site = { '/404': 404, '/410': 410, '/home': 'https://a.example/', '/500': 503, '/slow': 0, '/403': 403, '/moved': 'https://a.example/new' }
  expect(await Promise.all(['404', '410', 'home', '500', 'slow', '403', 'moved'].map((p) => checkPage(`https://a.example/${p}`)))).toEqual(['gone', 'gone', 'gone', 'down', 'down', 'ok', 'ok'])
  expect(await checkPage('https://a.example/')).toBe('ok')
  expect(await checkPage('http://169.254.169.254/x')).toBe('down')
  expect(fetch).toHaveBeenCalledTimes(8)
})

describe('saving', () => {
  it('keeps the pages and marks the ones that have gone', async () => {
    site = { '/old': 404 }
    const res = await put([{ name: 'Baking', url: 'example.com/old' }, { name: 'Orders', url: 'https://example.com/o#top' }])
    expect(await res.json()).toEqual({ links: [{ name: 'Baking', url: 'https://example.com/old', gone: true }, { name: 'Orders', url: 'https://example.com/o#top' }] })
    site = { '/o': 404 }
    expect((await recheckProductLinks()).map((l) => Boolean(l.gone))).toEqual([false, true])
    expect(await getProductLinks()).toHaveLength(2)
  })
  it.each([
    [[{ name: 'A', url: 'http://localhost/x' }]],
    [[{ name: 'A', url: 'javascript:alert(1)' }]],
    [[{ name: '', url: 'https://example.com' }]],
    [[{ name: 'A', url: 'https://example.com/1' }, { name: 'a', url: 'https://example.com/2' }]],
    ['x'],
  ])('refuses %j', async (links) => {
    expect((await put(links)).status).toBe(422)
    expect(store.size).toBe(0)
  })
})

it('gives a story the page for its feature, only while that page opens', async () => {
  store.set('product_links', JSON.stringify([{ name: 'Baking', url: 'https://help.example/b' }, { name: 'Orders', url: 'https://help.example/o' }]))
  site = { '/o': 500 }
  const story = (help?: string, helpFrom?: string[]) => ({ title: 't', what: 'w', why: 'y', help, helpFrom, market: [] })
  expect(await helpPages({ items: [story('h', ['Baking: Timers']), story(), story('h', ['Orders: Quotes']), story('h')] })).toEqual([{ name: 'Baking', url: 'https://help.example/b' }, undefined, undefined, undefined])
  expect(await helpPages({ items: [story('from before links')] })).toEqual([])
})
