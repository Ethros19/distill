import { NextRequest } from 'next/server'
import sharp from 'sharp'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const rows = vi.hoisted(() => new Map<string, string>())
vi.mock('drizzle-orm', async (original) => ({ ...(await original<typeof import('drizzle-orm')>()), eq: (_: unknown, value: string) => value }))
vi.mock('@/lib/db', () => ({
  db: {
    insert: () => ({ values: ({ key, value }: { key: string; value: string }) => ({ onConflictDoNothing: async () => void rows.set(key, value) }) }),
    select: () => ({ from: () => ({ where: async (key: string) => (rows.has(key) ? [{ value: rows.get(key) }] : []) }) }),
  },
}))

import { POST } from '@/app/api/settings/product-context/picture/route'
import { GET as plain } from '@/app/product-picture/[id]/route'
import { GET as tones } from '@/app/product-picture/[id]/tones/route'
import { GIF_MAX_BYTES, fitGif, moves } from '@/lib/gif'

const frame = (width: number, height: number, background: string) => sharp({ create: { width, height, channels: 3, background } }).png().toBuffer()
const gif = async (width: number, height: number, colours = ['#d6fd28', '#141414', '#8ab4ff']) =>
  sharp(await Promise.all(colours.map((c) => frame(width, height, c))), { join: { animated: true } }).gif({ delay: colours.map(() => 90), loop: 0 }).toBuffer()
const shape = async (bytes: Buffer) => {
  const { pages, width, pageHeight, loop, delay } = await sharp(bytes, { animated: true }).metadata()
  return { pages, width, pageHeight, loop, delay }
}
const upload = (body: Buffer, query = '') => POST(new NextRequest(`https://d.example/api/settings/product-context/picture${query}`, { method: 'POST', body: new Uint8Array(body) }))
const at = (id: string) => [new Request('https://d.example/'), { params: Promise.resolve({ id }) }] as const

beforeEach(() => rows.clear())

describe('a GIF', () => {
  it('gets narrower, and keeps every frame and its timing', async () => {
    expect(await shape((await fitGif(await gif(1600, 800)))!)).toEqual({ pages: 3, width: 1088, pageHeight: 544, loop: 0, delay: [90, 90, 90] })
    // One that is small already doesn't grow
    expect(await shape((await fitGif(await gif(700, 300)))!)).toMatchObject({ pages: 3, width: 700, pageHeight: 300 })
  })

  it('is trimmed to a square when it is tall, if asked', async () => {
    const tall = await gif(600, 1400)
    expect(await shape((await fitGif(tall, true))!)).toMatchObject({ pages: 3, width: 600, pageHeight: 600 })
    expect(await shape((await fitGif(tall))!)).toMatchObject({ width: 600, pageHeight: 1400 })
  })

  it('is uploaded and shown moving, also where pictures are printed in black on cream', async () => {
    const { id } = await (await upload(await gif(1600, 800))).json()
    for (const answer of [await plain(...at(id)), await tones(...at(id))]) {
      expect(answer.headers.get('content-type')).toBe('image/gif')
      expect(await shape(Buffer.from(await answer.arrayBuffer()))).toMatchObject({ pages: 3, width: 1088 })
    }
  })

  it('is printed like any other picture when it stands still', async () => {
    const still = await sharp(await frame(700, 300, '#d6fd28')).gif().toBuffer()
    expect(await moves(still)).toBe(false)
    const { id } = await (await upload(still)).json()
    expect((await tones(...at(id))).headers.get('content-type')).toBe('image/png')
  })

  it('is turned away when it is broken or too large, with the reason', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken = await upload(Buffer.from('GIF89a<script>alert(1)</script>'))
    expect([broken.status, (await broken.json()).error]).toEqual([422, expect.stringContaining("couldn't be opened")])
    const large = await upload(Buffer.concat([await gif(700, 300), Buffer.alloc(4_000_000)]))
    expect([large.status, (await large.json()).error]).toEqual([413, expect.stringContaining('under 4 MB')])
    expect((await upload(Buffer.from('<svg onload="alert(1)"/>'))).status).toBe(422)
    expect(rows.size).toBe(0)
  })

  it('keeps nothing that was hidden after its last frame', async () => {
    const made = (await fitGif(Buffer.concat([await gif(700, 300), Buffer.from('<script>alert(1)</script>')])))!
    expect(made.includes('<script>')).toBe(false)
    expect(made.length).toBeLessThan(GIF_MAX_BYTES)
  })
})
