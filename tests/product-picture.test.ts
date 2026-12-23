import { beforeEach, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const { store } = vi.hoisted(() => ({ store: new Map<string, string>() }))
vi.mock('drizzle-orm', async (original) => ({ ...(await original<object>()), eq: (_column: unknown, value: string) => value }))
vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({ from: () => ({ where: async (key: string) => (store.has(key) ? [{ value: store.get(key) }] : []) }) }),
    insert: () => ({ values: ({ key, value }: { key: string; value: string }) => ({ onConflictDoNothing: async () => void store.set(key, value) }) }),
  },
}))

import { POST } from '@/app/api/settings/product-context/picture/route'
import { GET } from '@/app/product-picture/[id]/route'

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('rest')])
const post = (body: Buffer) => POST(new NextRequest('https://d.example/x', { method: 'POST', body: new Uint8Array(body) }))
const get = (id: string) => GET(new Request('https://d.example'), { params: Promise.resolve({ id }) })
beforeEach(() => store.clear())

it('keeps a picture and gives it back', async () => {
  const { id } = await (await post(PNG)).json()
  const res = await get(id)
  expect(res.headers.get('content-type')).toBe('image/png')
  expect(Buffer.from(await res.arrayBuffer())).toEqual(PNG)
})
it('refuses anything else, whatever it calls itself', async () => {
  expect((await post(Buffer.from('<svg onload="alert(1)"/>'))).status).toBe(422)
  expect((await post(Buffer.alloc(0))).status).toBe(422)
  expect((await post(Buffer.concat([PNG, Buffer.alloc(1_000_000)]))).status).toBe(413)
  expect(store.size).toBe(0)
})
it('gives out nothing but pictures', async () => {
  store.set('product_picture:' + 'a'.repeat(32), Buffer.from('not a picture').toString('base64'))
  store.set('api_key_anthropic', 'secret')
  for (const id of ['a'.repeat(32), 'b'.repeat(32), '../api_key_anthropic', 'api_key_anthropic']) expect((await get(id)).status).toBe(404)
})
