import { NextRequest, NextResponse } from 'next/server'
import { WordingSchema } from '@/lib/wording'
import { saveWording } from '@/lib/wording-settings'

/** Who may do this is decided in lib/permissions.ts, as for the other settings */
export async function PUT(request: NextRequest) {
  const parsed = WordingSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Check the words and try again.' }, { status: 422 })
  await saveWording(parsed.data)
  return NextResponse.json({ ok: true })
}
