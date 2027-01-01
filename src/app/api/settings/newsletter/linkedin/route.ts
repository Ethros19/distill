import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getAccess, type Access } from '@/lib/auth'
import { LinkedInPostError, drawLinkedInImage, editLinkedInPost, moveLinkedInPost, writeLinkedInPost } from '@/lib/linkedin-post'
import { FIGURE_MAX, HEX, LINE_MAX, SLOTS_MAX, VOICES, type Voice } from '@/lib/linkedin-voice'
import { LLMError } from '@/lib/llm/errors'
import { hasRole } from '@/lib/permissions'

export const maxDuration = 120

/** Which post in the plan */
const place = z.coerce.number().int().min(0).max(SLOTS_MAX - 1)
const slot = place.default(0)

const Schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('write'), voice: z.enum(VOICES), slot, choice: z.object({ synthesisId: z.string().min(1).max(100), story: z.number().int().min(1).max(100) }).optional() }),
  // Longer than LinkedIn allows, so an edit in progress isn't lost
  z.object({
    action: z.literal('edit'),
    voice: z.enum(VOICES),
    slot,
    synthesisId: z.string().min(1).max(100),
    text: z.string().max(20_000),
    figure: z.string().trim().max(FIGURE_MAX),
    line: z.string().trim().max(LINE_MAX),
    color: z.string().regex(HEX).optional(),
    /** What the post is about, to know that it is still the one in this place */
    title: z.string().max(1000).optional(),
  }),
  z.object({ action: z.literal('move'), synthesisId: z.string().min(1).max(100), from: place, to: place }),
])

/** Everyone can post as themselves */
const maySpeakAs = (voice: Voice, { role }: Access) => voice === 'me' || hasRole(role, 'contentAdmin')
const NOT_COMPANY = 'Only admins can write as the company.'

/** The picture for this person's saved post */
export async function GET(request: NextRequest) {
  const access = await getAccess(request.headers)
  if (!access) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const voice = z.enum(VOICES).safeParse(request.nextUrl.searchParams.get('voice'))
  const at = slot.safeParse(request.nextUrl.searchParams.get('slot') ?? undefined)
  if (!voice.success || !at.success) return NextResponse.json({ error: 'Reload the page and try again.' }, { status: 422 })
  if (!maySpeakAs(voice.data, access)) return NextResponse.json({ error: NOT_COMPANY }, { status: 403 })
  try {
    const png = await drawLinkedInImage(access.userId, voice.data, at.data)
    if (!png) return NextResponse.json({ error: 'There is no post yet.' }, { status: 404 })
    return new NextResponse(png, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    console.error('[linkedin-post] image:', error)
    return NextResponse.json({ error: "Couldn't make the image." }, { status: 500 })
  }
}

/** Write this person's LinkedIn post from the newsletter, or keep their edits. Posts nothing. */
export async function POST(request: NextRequest) {
  const access = await getAccess(request.headers)
  if (!access) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const parsed = Schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Reload the page and try again.' }, { status: 422 })
  const body = parsed.data
  if (body.action !== 'move' && !maySpeakAs(body.voice, access)) return NextResponse.json({ error: NOT_COMPANY }, { status: 403 })
  try {
    if (body.action === 'write') return NextResponse.json(await writeLinkedInPost(access.userId, body.voice, body.choice, body.slot))
    if (body.action === 'move') {
      await moveLinkedInPost(access.userId, body.synthesisId, body.from, body.to)
      return NextResponse.json({ ok: true })
    }
    await editLinkedInPost(access.userId, body.synthesisId, body.voice, body, body.slot)
    return NextResponse.json({ ok: true })
  } catch (error) {
    if (error instanceof LinkedInPostError) return NextResponse.json({ error: error.message }, { status: 409 })
    console.error('[linkedin-post]', error)
    const message = error instanceof LLMError ? "The AI service didn't answer. Try again in a minute." : "Couldn't write the post. Try again."
    return NextResponse.json({ error: body.action === 'write' ? message : body.action === 'move' ? "The post wasn't moved. Try again." : "Your changes weren't saved. Try again." }, { status: 500 })
  }
}
