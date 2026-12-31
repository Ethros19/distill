import { drawGraphic, drawIcon } from '@/lib/story-graphic-card'
import { readGraphicFile } from '@/lib/story-pictures'

/** A newsletter drawing. Public, because mail apps fetch it without signing in. */
export async function GET(_: Request, { params }: { params: Promise<{ file: string }> }) {
  const found = readGraphicFile((await params).file)
  if (!found) return new Response(null, { status: 404 })
  return new Response(await ('icon' in found ? drawIcon(found.icon, found.color) : drawGraphic(found.graphic, found.color)), {
    headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable' },
  })
}
