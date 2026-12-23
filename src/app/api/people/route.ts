import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { PersonExistsError, addPerson, getAccess } from '@/lib/auth'
import { sendInvite } from '@/lib/auth-email'
import { getWorkspaceProfile } from '@/lib/company-config'
import { NewsletterError, addReaders } from '@/lib/newsletter'
import type { InviteRole } from '@/lib/invite'
import { ROLES, hasRole } from '@/lib/permissions'
import { listSubscribers, subscribe } from '@/lib/subscribers'

const AddSchema = z.object({
  email: z.email().max(254),
  name: z.string().trim().max(100).default(''),
  // Email-only people get Signals and can't sign in
  role: z.enum([...ROLES, 'emailOnly']),
  signals: z.boolean().default(false),
  /** Put them on the newsletter list in Resend too */
  newsletter: z.boolean().default(false),
})

/** They are added to Distill either way, so a problem in Resend is only reported */
async function toNewsletter(email: string, name: string): Promise<{ newsletterError?: string }> {
  try {
    const [firstName, ...rest] = name.trim().split(/\s+/)
    await addReaders([{ email, firstName, lastName: rest.join(' ') }])
    return {}
  } catch (error) {
    console.error('[people] not added to the newsletter:', error)
    return { newsletterError: error instanceof NewsletterError ? error.message : "Resend couldn't be reached." }
  }
}

/** Add someone who can sign in, or someone who only gets the Signals email, and email them what to do next */
export async function POST(request: NextRequest) {
  const access = await getAccess(request.headers)
  if (!access || !hasRole(access.role, 'accountAdmin')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const parsed = AddSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Enter a valid email address and choose a role.' }, { status: 422 })

  const { email, name, role, signals, newsletter } = parsed.data

  /** They are added either way, and the admin is told when the invite didn't go out */
  const invite = async (to: { role: InviteRole; signals: boolean; unsubscribe?: string }): Promise<boolean> => {
    try {
      const { companyName } = await getWorkspaceProfile()
      await sendInvite({ to: email, name, invitedBy: access.name, company: companyName ?? 'your company', origin: request.nextUrl.origin, ...to }, access.email)
      return true
    } catch (error) {
      console.error('[people] invite failed:', error instanceof Error ? error.message : error)
      return false
    }
  }

  if (role === 'emailOnly') {
    const listed = (await listSubscribers()).some((s) => s.active && s.email === email.trim().toLowerCase())
    if (listed) return NextResponse.json({ error: 'That person already gets the Signals email.' }, { status: 409 })
    const id = await subscribe(email, name)
    const emailed = await invite({ role, signals: true, unsubscribe: `${request.nextUrl.origin}/unsubscribe?id=${id}&edition=signals` })
    return NextResponse.json({ added: true, emailed, ...(newsletter ? await toNewsletter(email, name) : {}) }, { status: 201 })
  }

  try {
    await addPerson({ email, name, role })
    if (signals) await subscribe(email, name)
  } catch (error) {
    if (error instanceof PersonExistsError) return NextResponse.json({ error: 'That person already has access.' }, { status: 409 })
    console.error('[people] add failed:', error)
    return NextResponse.json({ error: "Couldn't add them. Try again." }, { status: 500 })
  }
  const extra = newsletter ? await toNewsletter(email, name) : {}

  return NextResponse.json({ added: true, emailed: await invite({ role, signals }), ...extra }, { status: 201 })
}
