import { getTableColumns } from 'drizzle-orm'
import { getAuthTables } from 'better-auth/db'
import { NextRequest } from 'next/server'
import { describe, expect, it, vi } from 'vitest'
import * as t from '@/lib/auth-schema'

vi.mock('@/lib/db', () => ({ db: {} }))
vi.mock('@/lib/auth-email', () => ({ canSendCodes: vi.fn(async () => false), sendSignInCode: vi.fn() }))

import { auth } from '@/lib/auth'
import { POST } from '@/app/api/auth/[...all]/route'

const TABLES = {
  user: t.authUsers,
  session: t.authSessions,
  account: t.authAccounts,
  verification: t.authVerifications,
  rateLimit: t.authRateLimits,
  organization: t.organizations,
  member: t.members,
  invitation: t.invitations,
}

describe('auth tables', () => {
  it('have every column this version of Better Auth uses', () => {
    const expected = getAuthTables(auth.options)
    expect(Object.keys(expected).sort()).toEqual(Object.keys(TABLES).sort())
    for (const [name, table] of Object.entries(TABLES)) {
      expect(Object.keys(getTableColumns(table)), name).toEqual(expect.arrayContaining(Object.keys(expected[name].fields)))
    }
  })
})

describe('auth endpoints', () => {
  const post = (path: string, body: unknown = {}) =>
    POST(new NextRequest(`http://localhost/api/auth${path}`, { method: 'POST', body: JSON.stringify(body) }))

  it.each(['/organization/create', '/organization/invite-member', '/email-otp/request-password-reset', '/sign-up/email'])(
    'does not expose %s',
    async (path) => {
      expect((await post(path)).status).toBe(404)
    },
  )

  it('says so when codes cannot be emailed', async () => {
    const res = await post('/email-otp/send-verification-otp', { email: 'a@example.com', type: 'sign-in' })
    expect(res.status).toBe(503)
  })
})
