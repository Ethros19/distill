import { readPicture } from '@/lib/product-picture'
import { toned } from '@/lib/print-response'

/** The picture in black on cream, for a newsletter in the style of a newspaper */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const picture = await readPicture((await params).id)
  return picture ? toned(picture.bytes) : new Response(null, { status: 404 })
}
