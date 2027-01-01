import { NextRequest, NextResponse } from 'next/server'
import { fitGif, isGif } from '@/lib/gif'
import { GIF_UPLOAD_MAX_BYTES } from '@/lib/picture-limits'
import { PICTURE_MAX_BYTES, savePicture } from '@/lib/product-picture'

/** Keep a picture of the product or of a story. It isn't used until a page or an article is saved with it. square: trims a tall GIF, which a browser can't do. */
export async function POST(request: NextRequest) {
  const bytes = Buffer.from(await request.arrayBuffer())
  const gif = isGif(bytes)
  if (bytes.length > (gif ? GIF_UPLOAD_MAX_BYTES : PICTURE_MAX_BYTES)) return NextResponse.json({ error: gif ? 'That GIF is too large. Use one under 4 MB.' : 'That picture is too large. Use one under 1 MB.' }, { status: 413 })
  let picture: Buffer | null = bytes
  if (gif) {
    try {
      picture = await fitGif(bytes, request.nextUrl.searchParams.has('square'))
    } catch (error) {
      console.error('[product-picture] GIF not opened:', error instanceof Error ? error.message : error)
      return NextResponse.json({ error: "That GIF couldn't be opened. Use a shorter or smaller one." }, { status: 422 })
    }
    if (!picture) return NextResponse.json({ error: 'That GIF is too long for an email. Use a shorter one, or one with fewer colours.' }, { status: 413 })
  }
  try {
    const id = await savePicture(picture)
    return id ? NextResponse.json({ id }) : NextResponse.json({ error: 'Choose a PNG, JPEG or GIF.' }, { status: 422 })
  } catch (error) {
    console.error('[product-picture] saving failed:', error)
    return NextResponse.json({ error: "The picture wasn't saved. Try again." }, { status: 500 })
  }
}
