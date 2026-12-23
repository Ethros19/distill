import { NextRequest, NextResponse } from 'next/server'
import { getAccess } from '@/lib/auth'
import { isPhoto } from '@/lib/page-store'
import { setHeadshot } from '@/lib/people'

/** Set or remove your own headshot */
export async function PUT(request: NextRequest) {
  const access = await getAccess(request.headers)
  if (!access) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const photo = (await request.json().catch(() => null))?.photo
  if (photo !== null && !(typeof photo === 'string' && isPhoto(photo))) return NextResponse.json({ error: 'Use a JPG or PNG picture.' }, { status: 422 })
  try {
    const id = await setHeadshot(access.userId, photo)
    if (photo && !id) return NextResponse.json({ error: 'Use a JPG or PNG picture.' }, { status: 422 })
    return NextResponse.json({ photo: id })
  } catch (error) {
    console.error('[headshot] saving failed:', error)
    return NextResponse.json({ error: "Your photo wasn't saved. Try again." }, { status: 500 })
  }
}
