import { NextRequest, NextResponse } from 'next/server'
import { APIError } from 'better-auth/api'
import { auth, deletePerson, getAccess, getOrganizationId } from '@/lib/auth'
import { updateReader } from '@/lib/newsletter'
import { hasRole, isRole } from '@/lib/permissions'
import { removeSubscriber } from '@/lib/subscribers'

type Params = { params: Promise<{ id: string }> }

const LAST_ADMIN = 'There must be at least one Account Admin. Make someone else one first.'

function failed(error: unknown) {
  if (error instanceof APIError) {
    const code = String(error.body?.code ?? '')
    if (code.startsWith('YOU_CANNOT_LEAVE')) return NextResponse.json({ error: LAST_ADMIN }, { status: 409 })
    if (code === 'MEMBER_NOT_FOUND') return NextResponse.json({ error: 'That person no longer has access.' }, { status: 404 })
  }
  console.error('[people] change failed:', error)
  return NextResponse.json({ error: "Couldn't make that change. Try again." }, { status: 500 })
}

/** Change someone's role. The id is their membership id. */
export async function PATCH(request: NextRequest, { params }: Params) {
  const access = await getAccess(request.headers)
  if (!access || !hasRole(access.role, 'accountAdmin')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const body = await request.json().catch(() => null)
  if (!isRole(body?.role)) return NextResponse.json({ error: 'Choose one of the listed roles.' }, { status: 422 })
  try {
    await auth.api.updateMemberRole({
      headers: request.headers,
      body: { memberId: (await params).id, role: body.role, organizationId: await getOrganizationId() },
    })
    return NextResponse.json({ role: body.role })
  } catch (error) {
    return failed(error)
  }
}

/** Remove someone and sign them out everywhere */
export async function DELETE(request: NextRequest, { params }: Params) {
  const access = await getAccess(request.headers)
  if (!access || !hasRole(access.role, 'accountAdmin')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  try {
    const { member } = await auth.api.removeMember({
      headers: request.headers,
      body: { memberIdOrEmail: (await params).id, organizationId: await getOrganizationId() },
    })
    const email = await deletePerson(member.userId)
    // If Resend can't be reached they stay on file, switched off, and the next sync takes them off the list
    if (email && (await updateReader(email, { removing: true }))) await removeSubscriber(email)
    return NextResponse.json({ removed: true })
  } catch (error) {
    return failed(error)
  }
}
