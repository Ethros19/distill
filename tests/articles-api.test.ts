import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const { access, articles, markEdit } = vi.hoisted(() => ({
  access: { now: null as { userId: string; role: string } | null },
  articles: Object.fromEntries(['approveArticle', 'changeArticlePicture', 'changeSeries', 'chooseLead', 'chooseSurvey', 'deleteArticle', 'draftArticle', 'loadArticle', 'nameEmail', 'saveArticleTake', 'saveWords', 'startBlank', 'testArticle', 'writeArticle', 'writeTrendsArticle'].map((name) => [name, vi.fn()])),
  markEdit: vi.fn(),
}))
vi.mock('@/lib/auth', () => ({ getAccess: async () => access.now }))
vi.mock('@/lib/db', () => ({ db: {} }))
vi.mock('@/lib/articles', () => articles)
vi.mock('@/lib/article-rounds', () => ({ anotherTopic: vi.fn() }))
vi.mock('@/lib/newsletter', () => ({ NewsletterError: class NewsletterError extends Error {}, findTopics: vi.fn() }))
vi.mock('@/lib/last-edit', () => ({ markEdit }))

import { POST } from '@/app/api/settings/articles/route'
import { NewsletterError } from '@/lib/newsletter'

const ID = '3b241101-e2bb-4255-8caf-4136c566a962'
const send = async (body: unknown) => {
  const response = await POST(new NextRequest('https://d.example/api/settings/articles', { method: 'POST', body: JSON.stringify(body) }))
  return [response.status, await response.json()]
}

beforeEach(() => {
  access.now = { userId: 'u1', role: 'contentAdmin' }
  for (const call of [...Object.values(articles), markEdit]) call.mockReset()
})

describe('the articles API', () => {
  it.each([null, { userId: 'u2', role: 'user' }, { userId: 'u3', role: 'viewer' }])('refuses %o, whatever is asked', async (who) => {
    access.now = who
    for (const body of [{ action: 'blank' }, { action: 'lead', id: ID }, { action: 'delete', id: ID }, { action: 'send', id: ID, version: 'v' }, { action: 'survey' }]) expect((await send(body))[0]).toBe(403)
    for (const call of Object.values(articles)) expect(call).not.toHaveBeenCalled()
  })

  it('writes a new article, and says who or what wrote it', async () => {
    articles.writeArticle.mockResolvedValue(ID)
    articles.startBlank.mockResolvedValue(ID)
    expect(await send({ action: 'write', id: null, topic: 'Why build?', articles: [], series: null })).toEqual([200, { id: ID }])
    expect(articles.writeArticle).toHaveBeenCalledWith(null, { topic: 'Why build?', chosen: [], series: null }, 'https://d.example')
    expect(markEdit).toHaveBeenLastCalledWith(ID, null)
    await send({ action: 'blank' })
    expect(markEdit).toHaveBeenLastCalledWith(ID, 'u1')
  })

  it('takes only the address of an article, and only a time to come', async () => {
    expect((await send({ action: 'lead', id: '../settings' }))[0]).toBe(422)
    expect((await send({ action: 'send', id: ID, version: 'a'.repeat(64), at: '2020-01-01T00:00:00Z' }))).toEqual([422, { error: 'Choose a time in the future.' }])
    expect((await send({ action: 'nothing' }))[0]).toBe(422)
    for (const call of Object.values(articles)) expect(call).not.toHaveBeenCalled()
  })

  it('says why not when it refuses, and keeps any other reason to itself', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    articles.chooseLead.mockRejectedValueOnce(new NewsletterError('Choose another one.')).mockRejectedValueOnce(new Error('secret detail'))
    expect(await send({ action: 'lead', id: ID })).toEqual([409, { error: 'Choose another one.' }])
    expect(await send({ action: 'lead', id: ID })).toEqual([500, { error: 'Something went wrong. Try again.' }])
  })
})
