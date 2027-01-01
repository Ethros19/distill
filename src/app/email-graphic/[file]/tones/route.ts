import { toned } from '@/lib/print-response'
import { GET as drawn } from '../route'

/** The drawing in black on its paper, for a newsletter in the style of a newspaper */
export async function GET(request: Request, context: { params: Promise<{ file: string }> }) {
  const drawing = await drawn(request, context)
  return drawing.ok ? toned(Buffer.from(await drawing.arrayBuffer()), request) : drawing
}
