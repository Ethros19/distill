import { printed } from '@/lib/print-response'
import { GET as drawn } from '../route'

/** The drawing in black dots. Newsletters that went out before January 2027 show it. */
export async function GET(request: Request, context: { params: Promise<{ file: string }> }) {
  const drawing = await drawn(request, context)
  return drawing.ok ? printed(Buffer.from(await drawing.arrayBuffer()), request) : drawing
}
