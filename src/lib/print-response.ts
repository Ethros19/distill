import { inTones, printWhole } from './paper/pictures'

/** Kept for good, because its address never means another picture */
async function answer(picture: Promise<Buffer>): Promise<Response> {
  try {
    return new Response(new Uint8Array(await picture), { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable' } })
  } catch (error) {
    console.error('[print] picture not printed:', error instanceof Error ? error.message : error)
    return new Response(null, { status: 404 })
  }
}

/** A picture in black dots on cream */
export const printed = (source: Buffer) => answer(printWhole(source))

/** A picture in smooth tones of black on cream, which keeps its words readable */
export const toned = (source: Buffer) => answer(inTones(source))
