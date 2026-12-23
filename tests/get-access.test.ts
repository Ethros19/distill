import { beforeEach, describe, expect, it, vi } from 'vitest'

const { results, queries } = vi.hoisted(() => ({ results: [] as unknown[][], queries: { n: 0 } }))
vi.mock('@/lib/db', () => ({
  db: {
    select: () => {
      queries.n++
      const rows = results.shift() ?? []
      const chain: Record<string, unknown> = {}
      for (const m of ['from', 'innerJoin', 'where', 'limit']) chain[m] = () => chain
      chain.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(rows).then(ok, bad)
      return chain
    },
  },
}))
vi.mock('@/lib/auth-email', () => ({ canSendCodes: vi.fn(), sendSignInCode: vi.fn() }))

import { auth, getAccess } from '@/lib/auth'

const signedIn = { session: {}, user: { id: 'u1', email: 'a@example.com', name: 'A' } }
const getSession = vi.spyOn(auth.api, 'getSession')
const cookie = new Headers({ cookie: 'better-auth.session_token=tok.signature' })

beforeEach(() => {
  results.length = 0
  queries.n = 0
})

describe('getAccess', () => {
  it('needs one query of its own for a signed-in person', async () => {
    getSession.mockResolvedValue(signedIn as never)
    results.push([{ userId: 'u1', role: 'contentAdmin' }])
    expect(await getAccess(cookie)).toEqual({ userId: 'u1', email: 'a@example.com', name: 'A', role: 'contentAdmin', photo: null })
    expect(queries.n).toBe(1)
  })

  it('refuses a cookie the library rejects, even when its token matches a real session', async () => {
    getSession.mockResolvedValue(null as never)
    results.push([{ userId: 'u1', role: 'accountAdmin' }])
    expect(await getAccess(cookie)).toBeNull()
  })

  it("never uses another person's role", async () => {
    getSession.mockResolvedValue(signedIn as never)
    results.push([{ userId: 'someone-else', role: 'accountAdmin' }], [{ role: 'user' }])
    expect((await getAccess(cookie))?.role).toBe('user')
  })

  it('refuses someone who was removed', async () => {
    getSession.mockResolvedValue(signedIn as never)
    expect(await getAccess(cookie)).toBeNull()
  })
})
