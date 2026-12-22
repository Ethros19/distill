import { NextRequest, NextResponse } from 'next/server'
import { getAccess } from '@/lib/auth'
import { subscribe, unsubscribe } from '@/lib/subscribers'

/** Turn your own Signals email on or off */
export async function PUT(request: NextRequest) {
  const access = await getAccess(request.headers)
  if (!access) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await request.json().catch(() => null)
  if (typeof body?.subscribed !== 'boolean') return NextResponse.json({ error: 'subscribed must be true or false' }, { status: 422 })
  if (body.subscribed) await subscribe(access.email, access.name)
  else await unsubscribe(access.email)
  return NextResponse.json({ subscribed: body.subscribed })
}
