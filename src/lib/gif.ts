import sharp from 'sharp'

/** A GIF has more in it than a picture, and every reader downloads all of it */
export const GIF_MAX_BYTES = 2_000_000
/** The same as the pictures that a browser makes smaller before it uploads them, then narrower until it fits */
const WIDTHS = [1088, 800, 600]
/** All its frames together. Guards against a small file that unpacks into a huge picture. */
const MAX_PIXELS = 150_000_000

export const isGif = (bytes: Buffer) => /^GIF8[79]a$/.test(bytes.subarray(0, 6).toString('latin1'))

/** More than one frame */
export const moves = async (bytes: Buffer) => isGif(bytes) && ((await sharp(bytes).metadata()).pages ?? 1) > 1

/**
 * Makes one small enough for an email, still moving. Drawing it again also drops anything hidden in the file.
 * noTaller: trims a tall one to a square. Null when it can't be made to fit. Throws on something that isn't a GIF.
 */
export async function fitGif(bytes: Buffer, noTaller = false): Promise<Buffer | null> {
  const open = () => sharp(bytes, { animated: true, limitInputPixels: MAX_PIXELS })
  const { width = 0, height = 0, pageHeight = height } = await open().metadata()
  const tall = noTaller && pageHeight > width
  for (const most of new Set(WIDTHS.map((w) => Math.min(w, width)))) {
    const made = await open().resize({ width: most, ...(tall ? { height: most, fit: 'cover' as const } : {}) }).gif().toBuffer()
    if (made.length <= GIF_MAX_BYTES) return made
  }
  return null
}
