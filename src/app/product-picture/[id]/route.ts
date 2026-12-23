import { readPicture } from '@/lib/product-picture'

/** A picture of the product. Public, because mail apps fetch it without signing in. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const picture = await readPicture((await params).id)
  if (!picture) return new Response(null, { status: 404 })
  return new Response(new Uint8Array(picture.bytes), {
    headers: { 'Content-Type': picture.type, 'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable' },
  })
}
