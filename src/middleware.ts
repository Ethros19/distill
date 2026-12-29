import { NextRequest, NextResponse } from 'next/server'
import { getAccess } from './lib/auth'
import { hasRole, requiredRole } from './lib/permissions'

/** Better Auth's cookie name, which gains a __Secure- prefix over https */
const SESSION_COOKIE = 'better-auth.session_token'

function unauthorized(request: NextRequest, expired = false) {
  if (request.nextUrl.pathname.startsWith('/api/')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const loginUrl = new URL('/login', request.url)
  if (expired) {
    loginUrl.searchParams.set('expired', '1')
  }
  // A link in an email leads to its page once they are signed in
  const { pathname, search } = request.nextUrl
  if (pathname !== '/dashboard') loginUrl.searchParams.set('next', pathname + search)
  return NextResponse.redirect(loginUrl)
}

// CSRF protection: validate Origin/Referer on mutating requests
export function isValidOrigin(request: NextRequest): boolean {
  const method = request.method
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true
  }

  const origin = request.headers.get('origin')
  if (!origin) {
    // Check Referer as fallback
    const referer = request.headers.get('referer')
    if (!referer) return false
    try {
      const refererUrl = new URL(referer)
      return refererUrl.host === request.nextUrl.host
    } catch {
      return false
    }
  }

  try {
    const originUrl = new URL(origin)
    return originUrl.host === request.nextUrl.host
  } catch {
    return false
  }
}

export async function middleware(request: NextRequest) {
  // CSRF protection for mutating requests
  if (!isValidOrigin(request)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  // Signing in happens before there is a session
  if (request.nextUrl.pathname.startsWith('/api/auth/')) {
    return NextResponse.next()
  }

  const cookie = request.cookies.getAll().find((c) => c.name.endsWith(SESSION_COOKIE))
  // Fast path: no cookie at all
  if (!cookie) {
    return unauthorized(request)
  }

  // Checked against the database, so a removed person or changed role takes effect at once
  const access = await getAccess(request.headers)
  if (!access) {
    const response = unauthorized(request, true)
    response.cookies.set(cookie.name, '', { path: '/', maxAge: 0, secure: cookie.name.startsWith('__Secure-') })
    return response
  }

  const { pathname } = request.nextUrl
  if (!hasRole(access.role, requiredRole(request.method, pathname))) {
    return pathname.startsWith('/api/')
      ? NextResponse.json({ error: "Your role doesn't allow this. Ask an Account Admin." }, { status: 403 })
      : NextResponse.redirect(new URL('/dashboard', request.url))
  }

  return NextResponse.next()
}

export const config = {
  runtime: 'nodejs',
  matcher: [
    '/dashboard/:path*',
    '/api/auth/:path*',
    '/api/people/:path*',
    '/api/me/:path*',
    '/api/chat/:path*',
    '/api/intake/:path*',
    '/api/inputs/:path*',
    '/api/synthesis/:path*',
    '/api/themes/:path*',
    '/api/trends/:path*',
    '/api/digests/:path*',
    '/api/admin/feeds/:path*',
    '/api/sources/:path*',
    '/api/settings/:path*',
    '/api/setup/:path*',
    '/api/accounts/:path*',
    '/api/signals/:path*',
  ],
}
