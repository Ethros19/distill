import { readPicture } from '@/lib/product-picture'
import { printed } from '@/lib/print-response'

/** The picture in black dots: a headshot, one in the daily paper, or one in a newsletter from before January 2027 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const picture = await readPicture((await params).id)
  return picture ? printed(picture.bytes, request) : new Response(null, { status: 404 })
}
