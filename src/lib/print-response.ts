import { PAPER, PAPERS, type PaperColour } from './paper/ink'
import { inTones, printWhole } from './paper/pictures'

/** The paper that the address asks for. Cream when it names none, as in every newsletter from before there was a choice. */
function paperOf({ url }: Request): string {
  const asked = new URL(url).searchParams.get('paper') ?? ''
  return Object.hasOwn(PAPERS, asked) ? PAPERS[asked as PaperColour].paper : PAPER
}

/** Kept for good, because its address never means another picture */
async function answer(picture: Promise<Buffer>): Promise<Response> {
  try {
    return new Response(new Uint8Array(await picture), { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable' } })
  } catch (error) {
    console.error('[print] picture not printed:', error instanceof Error ? error.message : error)
    return new Response(null, { status: 404 })
  }
}

/** A picture in black dots on paper */
export const printed = (source: Buffer, request: Request) => answer(printWhole(source, paperOf(request)))

/** A picture in smooth tones of black on paper, which keeps its words readable */
export const toned = (source: Buffer, request: Request) => answer(inTones(source, paperOf(request)))
