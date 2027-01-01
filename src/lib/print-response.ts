import { printWhole } from './paper/pictures'

/** A picture in black dots on cream, kept for good because its address never means another one */
export async function printed(source: Buffer): Promise<Response> {
  try {
    return new Response(new Uint8Array(await printWhole(source)), { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable' } })
  } catch (error) {
    console.error('[print] picture not printed:', error instanceof Error ? error.message : error)
    return new Response(null, { status: 404 })
  }
}
