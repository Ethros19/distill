import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getAccess } from '@/lib/auth'
import { hasRole } from '@/lib/permissions'
import { removeSubscriber, subscribe, unsubscribe } from '@/lib/subscribers'

const Email = z.email().max(254)
const PutSchema = z.object({ email: Email, name: z.string().max(100).default(''), signals: z.boolean() })
const DeleteSchema = z.object({ email: Email })

const isAdmin = async (request: NextRequest) => {
  const access = await getAccess(request.headers)
  return access !== null && hasRole(access.role, 'accountAdmin')
}
const forbidden = () => NextResponse.json({ error: 'Forbidden' }, { status: 403 })

/** Turn someone's Signals email on or off */
export async function PUT(request: NextRequest) {
  if (!(await isAdmin(request))) return forbidden()
  const parsed = PutSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 422 })
  const { email, name, signals } = parsed.data
  if (signals) await subscribe(email, name)
  else await unsubscribe(email)
  return NextResponse.json({ signals })
}

/** Take an email-only person off the list */
export async function DELETE(request: NextRequest) {
  if (!(await isAdmin(request))) return forbidden()
  const parsed = DeleteSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 422 })
  await removeSubscriber(parsed.data.email)
  return NextResponse.json({ removed: true })
}
