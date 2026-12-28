import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

vi.mock('@/lib/auth', () => ({
  getAccess: vi.fn(),
}))

// ---------------------------------------------------------------------------
// Import after mocks
// ---------------------------------------------------------------------------

import { middleware, isValidOrigin, config } from '@/middleware'
import { getAccess } from '@/lib/auth'
import type { Role } from '@/lib/permissions'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const HOST = 'localhost:3000'
const BASE_URL = `http://${HOST}`

function makeRequest(
  path: string,
  method: string,
  headers: Record<string, string> = {},
  cookie?: string,
): NextRequest {
  const url = `${BASE_URL}${path}`
  const req = new NextRequest(url, {
    method,
    headers: new Headers(headers),
  })
  if (cookie) {
    req.cookies.set('better-auth.session_token', cookie)
  }
  return req
}

// ---------------------------------------------------------------------------
// Tests: CSRF Origin Validation
// ---------------------------------------------------------------------------

describe('CSRF Origin Validation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('GET requests pass CSRF check (no Origin needed)', () => {
    const req = makeRequest('/dashboard', 'GET')
    expect(isValidOrigin(req)).toBe(true)
  })

  it('HEAD requests pass CSRF check', () => {
    const req = makeRequest('/dashboard', 'HEAD')
    expect(isValidOrigin(req)).toBe(true)
  })

  it('OPTIONS requests pass CSRF check (preflight)', () => {
    const req = makeRequest('/api/inputs', 'OPTIONS')
    expect(isValidOrigin(req)).toBe(true)
  })

  it('POST request with matching Origin header passes', () => {
    const req = makeRequest('/api/inputs', 'POST', {
      origin: BASE_URL,
    })
    expect(isValidOrigin(req)).toBe(true)
  })

  it('POST request with mismatched Origin is rejected', () => {
    const req = makeRequest('/api/inputs', 'POST', {
      origin: 'http://evil.com',
    })
    expect(isValidOrigin(req)).toBe(false)
  })

  it('POST request with no Origin but valid Referer passes', () => {
    const req = makeRequest('/api/inputs', 'POST', {
      referer: `${BASE_URL}/dashboard`,
    })
    expect(isValidOrigin(req)).toBe(true)
  })

  it('POST request with no Origin and no Referer is rejected', () => {
    const req = makeRequest('/api/inputs', 'POST')
    expect(isValidOrigin(req)).toBe(false)
  })

  it('POST request with no Origin and mismatched Referer is rejected', () => {
    const req = makeRequest('/api/inputs', 'POST', {
      referer: 'http://evil.com/page',
    })
    expect(isValidOrigin(req)).toBe(false)
  })

  it('DELETE request with valid Origin passes', () => {
    const req = makeRequest('/api/auth', 'DELETE', {
      origin: BASE_URL,
    })
    expect(isValidOrigin(req)).toBe(true)
  })

  it('PUT request with mismatched Origin is rejected', () => {
    const req = makeRequest('/api/synthesis', 'PUT', {
      origin: 'http://attacker.com',
    })
    expect(isValidOrigin(req)).toBe(false)
  })

  it('PATCH request with no Origin and invalid Referer URL is rejected', () => {
    const req = makeRequest('/api/inputs', 'PATCH', {
      referer: 'not-a-valid-url',
    })
    expect(isValidOrigin(req)).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// Tests: Middleware integration (CSRF + session)
// ---------------------------------------------------------------------------

describe('Middleware CSRF integration', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 403 for POST with mismatched Origin', async () => {
    const req = makeRequest('/api/inputs', 'POST', {
      origin: 'http://evil.com',
    }, 'valid-session-token')
    const res = await middleware(req)
    expect(res.status).toBe(403)
    const data = await res.json()
    expect(data.error).toBe('Forbidden')
  })

  it('returns 403 for POST with no Origin and no Referer', async () => {
    const req = makeRequest('/api/inputs', 'POST', {}, 'valid-session-token')
    const res = await middleware(req)
    expect(res.status).toBe(403)
  })

  it('/api/auth/* POST with valid Origin skips session validation', async () => {
    const req = makeRequest('/api/auth/sign-in/email-otp', 'POST', {
      origin: BASE_URL,
    })
    const res = await middleware(req)
    expect(res.status).toBe(200)
    expect(getAccess).not.toHaveBeenCalled()
  })

  it('/api/auth/* POST with bad Origin is still rejected with 403', async () => {
    const req = makeRequest('/api/auth/sign-in/email-otp', 'POST', {
      origin: 'http://evil.com',
    })
    const res = await middleware(req)
    expect(res.status).toBe(403)
  })
})

describe('Middleware route coverage', () => {
  it('requires a session for the accounts and signals APIs', () => {
    expect(config.matcher).toContain('/api/accounts/:path*')
    expect(config.matcher).toContain('/api/signals/:path*')
  })
})

describe('Middleware roles', () => {
  const as = (role: Role) =>
    vi.mocked(getAccess).mockResolvedValue({ userId: 'u', email: 'a@example.com', name: 'A', role, photo: null })
  const call = (path: string, method = 'GET') => middleware(makeRequest(path, method, { origin: BASE_URL }, 'token'))

  it('signs out someone whose access was removed', async () => {
    vi.mocked(getAccess).mockResolvedValue(null)
    const res = await call('/dashboard')
    expect(res.headers.get('location')).toContain('/login?expired=1')
    expect(res.cookies.get('better-auth.session_token')?.value).toBe('')
  })

  it('remembers the page a signed-out link was for', async () => {
    vi.mocked(getAccess).mockResolvedValue(null)
    const to = async (path: string) => new URL((await call(path)).headers.get('location')!).searchParams.get('next')
    expect(await to('/dashboard/signals/1?a=b')).toBe('/dashboard/signals/1?a=b')
    expect(await to('/dashboard')).toBeNull()
  })

  it('lets a User read and add feedback, but not change content', async () => {
    as('user')
    expect((await call('/dashboard/signals')).status).toBe(200)
    expect((await call('/api/intake/paste', 'POST')).status).toBe(200)
    expect((await call('/api/signals/1', 'PATCH')).status).toBe(403)
    expect((await call('/dashboard/sources')).headers.get('location')).toBe(`${BASE_URL}/dashboard`)
    expect((await call('/api/settings/newsletter', 'POST')).status).toBe(403)
    // For their own LinkedIn post
    expect((await call('/dashboard/publish/linkedin')).status).toBe(200)
    expect((await call('/dashboard/publish/web-page')).headers.get('location')).toBe(`${BASE_URL}/dashboard`)
    expect((await call('/api/settings/newsletter/linkedin', 'POST')).status).toBe(200)
  })

  it('keeps people and keys for Account Admins', async () => {
    as('contentAdmin')
    expect((await call('/api/signals/1', 'PATCH')).status).toBe(200)
    expect((await call('/api/people', 'POST')).status).toBe(403)
    expect((await call('/api/settings/api-keys')).status).toBe(403)
    as('accountAdmin')
    expect((await call('/api/people', 'POST')).status).toBe(200)
  })
})
