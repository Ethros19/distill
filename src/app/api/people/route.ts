import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { PersonExistsError, addPerson, getAccess } from '@/lib/auth'
import { sendWelcome } from '@/lib/auth-email'
import { getWorkspaceProfile } from '@/lib/company-config'
import { SUBSCRIPTIONS } from '@/lib/editions'
import { updateReader } from '@/lib/newsletter'
import { ROLES, hasRole } from '@/lib/permissions'
import { addSubscriber, setEdition } from '@/lib/subscribers'

const AddSchema = z.object({
  email: z.email().max(254),
  name: z.string().trim().max(100).default(''),
  // Email-only people get the weekly email and can't sign in
  role: z.enum([...ROLES, 'emailOnly']),
  edition: z.enum([...SUBSCRIPTIONS, 'off']).default('off'),
})

/** Add someone who can sign in (and email them a link), or someone who only gets the weekly email */
export async function POST(request: NextRequest) {
  const access = await getAccess(request.headers)
  if (!access || !hasRole(access.role, 'accountAdmin')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const parsed = AddSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Enter a valid email address and choose a role.' }, { status: 422 })

  const { email, name, role, edition } = parsed.data
  if (role === 'emailOnly') {
    if (edition === 'off') return NextResponse.json({ error: 'Choose which weekly email they get.' }, { status: 422 })
    if (await addSubscriber(email, name, edition)) {
      await updateReader(email)
      return NextResponse.json({ added: true }, { status: 201 })
    }
    return NextResponse.json({ error: 'That person is already on the list. Change their email below.' }, { status: 409 })
  }

  try {
    await addPerson({ email, name, role })
    if (edition !== 'off') {
      await setEdition(email, name, edition)
      await updateReader(email)
    }
  } catch (error) {
    if (error instanceof PersonExistsError) return NextResponse.json({ error: 'That person already has access.' }, { status: 409 })
    console.error('[people] add failed:', error)
    return NextResponse.json({ error: "Couldn't add them. Try again." }, { status: 500 })
  }

  try {
    const { companyName } = await getWorkspaceProfile()
    await sendWelcome(email, {
      invitedBy: access.name,
      company: companyName ?? 'your company',
      origin: request.nextUrl.origin,
    })
    return NextResponse.json({ added: true, emailed: true }, { status: 201 })
  } catch (error) {
    // They can sign in either way; the admin is told to pass the link on
    console.error('[people] welcome email failed:', error instanceof Error ? error.message : error)
    return NextResponse.json({ added: true, emailed: false }, { status: 201 })
  }
}
