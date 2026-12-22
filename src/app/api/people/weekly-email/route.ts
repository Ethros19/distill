import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getAccess } from '@/lib/auth'
import { SUBSCRIPTIONS } from '@/lib/editions'
import { updateReader } from '@/lib/newsletter'
import { hasRole } from '@/lib/permissions'
import { removeSubscriber, setEdition, unsubscribe } from '@/lib/subscribers'

const Email = z.email().max(254)
const PutSchema = z.object({ email: Email, name: z.string().max(100).default(''), edition: z.enum([...SUBSCRIPTIONS, 'off']) })
const DeleteSchema = z.object({ email: Email })

const isAdmin = async (request: NextRequest) => {
  const access = await getAccess(request.headers)
  return access !== null && hasRole(access.role, 'accountAdmin')
}
const forbidden = () => NextResponse.json({ error: 'Forbidden' }, { status: 403 })

/** Choose which version of the weekly email someone gets, or none */
export async function PUT(request: NextRequest) {
  if (!(await isAdmin(request))) return forbidden()
  const parsed = PutSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Choose Newsletter, Signals, Both or Off.' }, { status: 422 })
  const { email, name, edition } = parsed.data
  if (edition === 'off') await unsubscribe(email)
  else await setEdition(email, name, edition)
  await updateReader(email)
  return NextResponse.json({ edition })
}

/** Take an email-only person off the list */
export async function DELETE(request: NextRequest) {
  if (!(await isAdmin(request))) return forbidden()
  const parsed = DeleteSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 422 })
  // Nothing would be left to put this right later, so Resend goes first
  if (!(await updateReader(parsed.data.email, { removing: true }))) {
    return NextResponse.json({ error: "Couldn't take them off the newsletter list in Resend. Try again." }, { status: 502 })
  }
  await removeSubscriber(parsed.data.email)
  return NextResponse.json({ removed: true })
}
