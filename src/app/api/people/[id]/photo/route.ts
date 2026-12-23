import { NextRequest, NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { getAccess } from '@/lib/auth'
import { members } from '@/lib/auth-schema'
import { db } from '@/lib/db'
import { isPhoto } from '@/lib/page-store'
import { setHeadshot } from '@/lib/people'
import { hasRole } from '@/lib/permissions'

/** Set or remove someone's headshot. The id is their membership id, as in the route above. */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const access = await getAccess(request.headers)
  if (!access || !hasRole(access.role, 'accountAdmin')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const photo = (await request.json().catch(() => null))?.photo
  if (photo !== null && !(typeof photo === 'string' && isPhoto(photo))) return NextResponse.json({ error: 'Use a JPG or PNG picture.' }, { status: 422 })
  try {
    const [member] = await db.select({ id: members.userId }).from(members).where(eq(members.id, (await params).id)).limit(1)
    if (!member) return NextResponse.json({ error: 'That person no longer has access.' }, { status: 404 })
    const saved = await setHeadshot(member.id, photo)
    if (photo && !saved) return NextResponse.json({ error: 'Use a JPG or PNG picture.' }, { status: 422 })
    return NextResponse.json({ photo: saved })
  } catch (error) {
    console.error('[people] saving a headshot failed:', error)
    return NextResponse.json({ error: "The photo wasn't saved. Try again." }, { status: 500 })
  }
}
