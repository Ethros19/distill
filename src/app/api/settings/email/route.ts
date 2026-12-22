import { NextRequest, NextResponse } from 'next/server'
import { EmailDesignSchema } from '@/lib/email-design'
import { saveEmailDesign } from '@/lib/weekly-email'

/** Save how the weekly emails look and what goes in them */
export async function PUT(request: NextRequest) {
  const parsed = EmailDesignSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    const { path, message } = parsed.error.issues[0]
    return NextResponse.json({ error: message, field: path.join('.') }, { status: 422 })
  }
  await saveEmailDesign(parsed.data)
  return NextResponse.json({ design: parsed.data })
}
