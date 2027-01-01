import { moves } from '@/lib/gif'
import { readPicture } from '@/lib/product-picture'
import { toned } from '@/lib/print-response'
import { GET as asItIs } from '../route'

/** The picture in black on its paper, for a newsletter in the style of a newspaper. A GIF that moves stays as it is, because in print it would stand still. */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const picture = await readPicture((await context.params).id)
  if (!picture) return new Response(null, { status: 404 })
  return (await moves(picture.bytes)) ? asItIs(request, context) : toned(picture.bytes, request)
}
