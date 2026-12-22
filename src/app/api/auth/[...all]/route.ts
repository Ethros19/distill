import { NextRequest, NextResponse } from 'next/server'
import { auth, ensureFirstAdmin } from '@/lib/auth'
import { canSendCodes } from '@/lib/auth-email'

/**
 * The only Better Auth endpoints reachable from a browser. The library offers
 * many more (creating organizations, inviting, changing email); people are
 * managed through /api/people instead.
 */
const SEND_CODE = '/api/auth/email-otp/send-verification-otp'
const ALLOWED = [SEND_CODE, '/api/auth/sign-in/email-otp', '/api/auth/sign-out']

export async function POST(request: NextRequest) {
  const path = request.nextUrl.pathname
  if (!ALLOWED.includes(path)) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  if (path === SEND_CODE) {
    const body = await request.clone().json().catch(() => null)
    if (typeof body?.email !== 'string' || body.type !== 'sign-in') {
      return NextResponse.json({ message: 'Enter your email address.' }, { status: 400 })
    }
    if (!(await canSendCodes())) {
      return NextResponse.json(
        { message: "Distill can't send email yet, so it can't send your code. Contact whoever set it up for you." },
        { status: 503 },
      )
    }
    await ensureFirstAdmin(body.email)
  }
  return auth.handler(request)
}
