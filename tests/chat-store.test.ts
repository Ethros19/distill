import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const store = new Map<string, string>()
const KEY = 'distill-chat'

function stream(...events: object[]) {
  return new Response(events.map((e) => JSON.stringify(e) + '\n').join(''))
}

/** A fresh module is what a page reload gives us */
async function freshStore() {
  vi.resetModules()
  return import('@/app/dashboard/chat/lib/chat-store')
}

beforeEach(() => {
  store.clear()
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  })
  vi.stubGlobal('window', { addEventListener: vi.fn() })
})
afterEach(() => vi.unstubAllGlobals())

describe('chat store', () => {
  it('keeps a question filled in from another page, along with the earlier conversation', async () => {
    store.set(KEY, JSON.stringify({ messages: [{ role: 'user', content: 'Before' }], draft: 'old' }))
    const chat = await freshStore()
    chat.setDraft('From the newsletter page')
    expect(chat.getSnapshot()).toMatchObject({ draft: 'From the newsletter page', messages: [{ content: 'Before' }] })
  })

  it('keeps the conversation with no page mounted, and across a reload', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => stream({ type: 'text', value: 'Hel' }, { type: 'text', value: 'lo' }, { type: 'done' })))
    const chat = await freshStore()
    chat.getSnapshot()
    await chat.sendMessage('Hi')
    expect(chat.getSnapshot().messages.map((m) => m.content)).toEqual(['Hi', 'Hello'])
    expect(chat.getSnapshot().streaming).toBe(false)

    const reloaded = await freshStore()
    expect(reloaded.getSnapshot().messages.map((m) => m.content)).toEqual(['Hi', 'Hello'])
  })

  it('marks an answer cut off by a reload as interrupted', async () => {
    store.set(KEY, JSON.stringify({ messages: [{ role: 'user', content: 'Q' }, { role: 'assistant', content: 'par', streaming: true }] }))
    const chat = await freshStore()
    expect(chat.getSnapshot().messages[1]).toMatchObject({ content: 'par', streaming: false, interrupted: true })
  })

  it('clears everything, and ignores an answer still arriving', async () => {
    let answer!: (r: Response) => void
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((r) => { answer = r })))
    const chat = await freshStore()
    chat.getSnapshot()
    const pending = chat.sendMessage('Hi')
    chat.clearChat()
    answer(stream({ type: 'text', value: 'late' }))
    await pending
    expect(chat.getSnapshot()).toMatchObject({ messages: [], streaming: false, error: null })
    expect(store.has(KEY)).toBe(false)
  })

  it('keeps the question when the request fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'Nope' }, { status: 500 })))
    const chat = await freshStore()
    chat.getSnapshot()
    await chat.sendMessage('Hi')
    expect(chat.getSnapshot()).toMatchObject({ messages: [{ role: 'user', content: 'Hi' }], error: 'Nope' })
  })

  it('sends a bounded history that starts with the user and has no empty turns', async () => {
    const { toApiMessages } = await freshStore()
    const long = Array.from({ length: 61 }, (_, i) => ({ role: i % 2 ? ('assistant' as const) : ('user' as const), content: `m${i}` }))
    const sent = toApiMessages([...long, { role: 'assistant', content: '' }])
    expect(sent.length).toBeLessThanOrEqual(40)
    expect(sent[0].role).toBe('user')
    expect(sent.at(-1)?.content).toBe('m60')
  })
})
