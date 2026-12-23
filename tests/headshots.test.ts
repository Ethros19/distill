import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const { getAccess, savePicture, set, rows, linkedIn } = vi.hoisted(() => ({
  getAccess: vi.fn(),
  savePicture: vi.fn(),
  set: vi.fn(),
  rows: [] as object[],
  linkedIn: { writeLinkedInPost: vi.fn(), editLinkedInPost: vi.fn(), drawLinkedInImage: vi.fn(), LinkedInPostError: class extends Error {} },
}))
vi.mock('@/lib/auth', () => ({ getAccess, auth: {}, deletePerson: vi.fn(), getOrganizationId: vi.fn() }))
vi.mock('@/lib/linkedin-post', () => linkedIn)
vi.mock('@/lib/product-picture', () => ({ PICTURE_ID: /^[0-9a-f]{32}$/, savePicture }))
vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({ from: () => ({ where: () => ({ limit: async () => rows }), innerJoin: () => ({ where: () => ({ limit: async () => rows }) }) }) }),
    update: () => ({ set: (value: { image?: string | null; name?: string }) => ({ where: async () => void set(value.name ?? value.image) }) }),
  },
}))

import { PUT } from '@/app/api/me/photo/route'
import { PATCH as change } from '@/app/api/people/[id]/route'
import { PUT as putTheirs } from '@/app/api/people/[id]/photo/route'
import { GET as image, POST as linkedInPost } from '@/app/api/settings/newsletter/linkedin/route'
import { showsAuthor } from '@/lib/newsletter-page'
import { authorNow, getPerson } from '@/lib/people'

const ID = 'a'.repeat(32)
const send = (photo: unknown) => PUT(new NextRequest('https://d.example/api/me/photo', { method: 'PUT', body: JSON.stringify({ photo }) }))
const row = (patch: object = {}) => rows.splice(0, rows.length, { id: 'u', name: 'Bo', email: 'bo@acme.example', image: ID, ...patch })

beforeEach(() => {
  vi.clearAllMocks()
  rows.length = 0
  getAccess.mockResolvedValue({ userId: 'u', role: 'user' })
  savePicture.mockResolvedValue(ID)
})

describe('your own headshot', () => {
  it('is saved, and can be removed', async () => {
    expect(await (await send('data:image/jpeg;base64,/9j/')).json()).toEqual({ photo: ID })
    expect(await (await send(null)).json()).toEqual({ photo: null })
    expect(set.mock.calls).toEqual([[ID], [null]])
  })

  it.each([['data:image/svg+xml;base64,PHN2Zz4='], ['https://evil.example/x.png'], [undefined], [7]])('refuses %s', async (photo) => {
    expect((await send(photo)).status).toBe(422)
    expect(set).not.toHaveBeenCalled()
  })

  it('refuses a file that only claims to be a picture', async () => {
    savePicture.mockResolvedValue(null)
    expect((await send('data:image/png;base64,AAAA')).status).toBe(422)
    expect(set).not.toHaveBeenCalled()
  })
})

describe("someone else's headshot, from the Users page", () => {
  const theirs = (photo: unknown) =>
    putTheirs(new NextRequest('https://d.example/x', { method: 'PUT', body: JSON.stringify({ photo }) }), { params: Promise.resolve({ id: 'm' }) })

  it('is for Account Admins', async () => {
    row()
    for (const role of ['user', 'contentAdmin']) {
      getAccess.mockResolvedValue({ userId: 'x', role })
      expect((await theirs(null)).status).toBe(403)
    }
    expect(set).not.toHaveBeenCalled()
    getAccess.mockResolvedValue({ userId: 'x', role: 'accountAdmin' })
    expect(await (await theirs('data:image/jpeg;base64,/9j/')).json()).toEqual({ photo: ID })
    expect(await (await theirs(null)).json()).toEqual({ photo: null })
    expect(set.mock.calls).toEqual([[ID], [null]])
  })

  it('refuses anything but a picture, and someone who was removed', async () => {
    getAccess.mockResolvedValue({ userId: 'x', role: 'accountAdmin' })
    expect((await theirs('https://evil.example/x.png')).status).toBe(422)
    expect((await theirs(null)).status).toBe(404)
    expect(set).not.toHaveBeenCalled()
  })
})

describe("someone's name, from the Users page", () => {
  const rename = (name: string) =>
    change(new NextRequest('https://d.example/x', { method: 'PATCH', body: JSON.stringify({ name }) }), { params: Promise.resolve({ id: 'm' }) })

  it('is changed by Account Admins only', async () => {
    row()
    getAccess.mockResolvedValue({ userId: 'x', role: 'contentAdmin' })
    expect((await rename('Bo Li')).status).toBe(403)
    getAccess.mockResolvedValue({ userId: 'x', role: 'accountAdmin' })
    expect(await (await rename('  Bo Li ')).json()).toEqual({ name: 'Bo Li' })
    expect(set.mock.calls).toEqual([['Bo Li']])
  })

  it('refuses no name, an email address, and someone who was removed', async () => {
    getAccess.mockResolvedValue({ userId: 'x', role: 'accountAdmin' })
    for (const name of [' ', 'bo@acme.example', 'x'.repeat(101)]) expect((await rename(name)).status).toBe(422)
    expect((await rename('Bo')).status).toBe(404)
    expect(set).not.toHaveBeenCalled()
  })
})

describe('a draft with an old name or photo', () => {
  const html = (name: string, photo = '') => `<h2>${name.split(' ')[0]}&#39;s take</h2><p>${name}</p>${photo && `<img src="https://d.example/headshot/${photo}">`}`

  it('is noticed', () => {
    expect(showsAuthor(html('Bo O&#39;Li &amp; Co', ID), { name: "Bo O'Li & Co", photo: ID })).toBe(true)
    expect(showsAuthor(html('Bo'), { name: 'Bo', photo: null })).toBe(true)
    expect(showsAuthor(html('Bo'), { name: 'Bo Li', photo: null })).toBe(false)
    expect(showsAuthor(html('Bo'), { name: 'Cy', photo: null })).toBe(false)
    expect(showsAuthor(html('Bo'), { name: 'Bo', photo: ID })).toBe(false)
  })
})

describe('who a take is from', () => {
  it('ignores an address someone put in place of a photo, and an email address as a name', async () => {
    row({ image: 'https://evil.example/x.png', name: 'bo@acme.example' })
    expect(await getPerson('u')).toMatchObject({ photo: null, name: '' })
  })

  it('uses their newest photo, and what was saved once they are gone', async () => {
    const by = { id: 'u', name: 'Bo', photo: 'b'.repeat(32) }
    row()
    expect(await authorNow(by)).toEqual({ name: 'Bo', photo: ID })
    row({ image: null })
    expect(await authorNow(by)).toEqual({ name: 'Bo' })
    rows.length = 0
    expect(await authorNow(by)).toEqual({ name: 'Bo', photo: by.photo })
  })
})

describe('LinkedIn posts for Users', () => {
  const write = (voice: string) => linkedInPost(new NextRequest('https://d.example/x', { method: 'POST', body: JSON.stringify({ action: 'write', voice }) }))
  const draw = (voice: string) => image(new NextRequest(`https://d.example/x?voice=${voice}`))

  it('are their own, never the company\'s', async () => {
    linkedIn.writeLinkedInPost.mockResolvedValue({})
    linkedIn.drawLinkedInImage.mockResolvedValue(new ArrayBuffer(1))
    expect([(await write('me')).status, (await draw('me')).status]).toEqual([200, 200])
    expect([(await write('company')).status, (await draw('company')).status]).toEqual([403, 403])
    expect(linkedIn.writeLinkedInPost.mock.calls.map(([user, voice]) => [user, voice])).toEqual([['u', 'me']])
    getAccess.mockResolvedValue({ userId: 'u', role: 'contentAdmin' })
    expect((await write('company')).status).toBe(200)
  })

  it('need someone signed in', async () => {
    getAccess.mockResolvedValue(null)
    expect((await write('me')).status).toBe(401)
  })
})
