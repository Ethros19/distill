import { NextRequest, NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { APIError } from 'better-auth/api'
import { auth, deletePerson, getAccess, getOrganizationId } from '@/lib/auth'
import { members } from '@/lib/auth-schema'
import { db } from '@/lib/db'
import { renamePerson } from '@/lib/people'
import { hasRole, isRole } from '@/lib/permissions'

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

async function rename(id: string, name: string) {
  // An address is never shown to readers, so it can't be a name
  if (!name || name.length > 100 || name.includes('@')) return NextResponse.json({ error: 'Enter a name, not an email address.' }, { status: 422 })
  try {
    const [member] = await db.select({ id: members.userId }).from(members).where(eq(members.id, id)).limit(1)
    if (!member) return NextResponse.json({ error: 'That person no longer has access.' }, { status: 404 })
    await renamePerson(member.id, name)
    return NextResponse.json({ name })
  } catch (error) {
    return failed(error)
  }
}

/** Change someone's name or role. The id is their membership id. */
export async function PATCH(request: NextRequest, { params }: Params) {
  const access = await getAccess(request.headers)
  if (!access || !hasRole(access.role, 'accountAdmin')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const body = await request.json().catch(() => null)
  if (typeof body?.name === 'string') return rename((await params).id, body.name.trim())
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
    await deletePerson(member.userId)
    return NextResponse.json({ removed: true })
  } catch (error) {
    return failed(error)
  }
}
