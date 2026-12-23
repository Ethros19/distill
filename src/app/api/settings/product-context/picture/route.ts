import { NextRequest, NextResponse } from 'next/server'
import { PICTURE_MAX_BYTES, savePicture } from '@/lib/product-picture'

/** Keep a picture of the product. It isn't used until a product page is saved with it. */
export async function POST(request: NextRequest) {
  const bytes = Buffer.from(await request.arrayBuffer())
  if (bytes.length > PICTURE_MAX_BYTES) return NextResponse.json({ error: 'That picture is too large. Use one under 1 MB.' }, { status: 413 })
  try {
    const id = await savePicture(bytes)
    return id ? NextResponse.json({ id }) : NextResponse.json({ error: 'Choose a PNG or JPEG picture.' }, { status: 422 })
  } catch (error) {
    console.error('[product-picture] saving failed:', error)
    return NextResponse.json({ error: "The picture wasn't saved. Try again." }, { status: 500 })
  }
}
