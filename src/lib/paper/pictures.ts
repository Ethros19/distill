import sharp, { type ResizeOptions } from 'sharp'
import { ICONS, type Icon } from '../graphic-icons'
import { INK, PAPER } from './ink'

/** Pictures for the paper, printed the way a newspaper would: black dots on cream */

export { INK, PAPER }

/** Twice the size they are shown at, so they are sharp on phones */
export const SIZES = { lead: { width: 1288, height: 560 }, story: { width: 620, height: 340 }, graph: { width: 1288, height: 240 } }
export type Size = 'lead' | 'story'

/** A picture smaller than this turns to mush */
const LEAST = 300
/** By what the file holds, not what its site calls it. A drawing in SVG can hold more than a picture. */
const PHOTOS = ['jpeg', 'png', 'webp', 'gif', 'heif']
/** Guards against a small file that unpacks into a huge picture */
const MAX_PIXELS = 50_000_000

/** How dark each spot has to be before it gets ink, laid out so the dots run at an angle */
const SCREEN = [
  [14, 13, 10, 8, 2, 3],
  [16, 18, 12, 7, 1, 4],
  [15, 17, 11, 9, 6, 5],
  [8, 2, 3, 14, 13, 10],
  [7, 1, 4, 16, 18, 12],
  [9, 6, 5, 15, 17, 11],
]

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const ink = rgb(INK)

/** Pulls the middle tones apart. Newsprint loses them otherwise. */
const contrast = (v: number) => {
  const curve = (x: number) => 1 / (1 + Math.exp(4 * (0.45 - x)))
  return (curve(v) - curve(0)) / (curve(1) - curve(0))
}
const TONES = Array.from({ length: 256 }, (_, v) => contrast(v / 255))

/** Turns any photo or drawing into two colours. Throws on something that isn't a picture. */
export const newsprint = (source: Buffer, size: Size, position: 'attention' | 'centre' = 'centre'): Promise<Buffer> =>
  inDots(source, { ...SIZES[size], fit: 'cover', position })

/** The same without cropping, for a headshot or a picture that a person chose for the daily paper */
export const printWhole = (source: Buffer, on = PAPER): Promise<Buffer> => inDots(source, { width: SIZES.lead.width, height: 2 * SIZES.lead.width, fit: 'inside' }, on)

/** In the same ink, but with smooth tones, so that words in the picture stay sharp. For a picture that someone chose. */
export async function inTones(source: Buffer, on = PAPER): Promise<Buffer> {
  const paper = rgb(on)
  const { data, info: { width, height } } = await sharp(source, { limitInputPixels: MAX_PIXELS })
    .rotate()
    .flatten({ background: '#ffffff' })
    .resize({ width: SIZES.lead.width, height: 2 * SIZES.lead.width, fit: 'inside', withoutEnlargement: true })
    .greyscale()
    .normalise()
    .extractChannel(0)
    .raw()
    .toBuffer({ resolveWithObject: true })
  const pixels = Buffer.alloc(data.length * 3)
  data.forEach((v, at) => pixels.set(ink.map((dark, i) => Math.round(dark + ((paper[i] - dark) * v) / 255)), at * 3))
  return sharp(pixels, { raw: { width, height, channels: 3 } }).png({ palette: true, colours: 64, dither: 0, compressionLevel: 9 }).toBuffer()
}

async function inDots(source: Buffer, size: ResizeOptions, on = PAPER): Promise<Buffer> {
  const paper = rgb(on)
  const { data, info: { width, height } } = await sharp(source, { limitInputPixels: MAX_PIXELS })
    .rotate()
    .flatten({ background: '#ffffff' })
    .resize(size)
    .greyscale()
    .normalise()
    .extractChannel(0)
    .raw()
    .toBuffer({ resolveWithObject: true })
  const pixels = Buffer.alloc(width * height * 3)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = y * width + x
      const color = TONES[data[at]] * 19 > SCREEN[y % 6][x % 6] ? paper : ink
      pixels.set(color, at * 3)
    }
  }
  return sharp(pixels, { raw: { width, height, channels: 3 } }).png({ palette: true, colours: 2, dither: 0, compressionLevel: 9 }).toBuffer()
}

/** A photo from an article. Null when it can't be used, such as a logo or a broken file. */
export async function printPhoto(source: Buffer, size: Size): Promise<Buffer | null> {
  try {
    const { format, width = 0, height = 0 } = await sharp(source, { limitInputPixels: MAX_PIXELS }).metadata()
    if (!PHOTOS.includes(format)) return null
    if (width < LEAST || height < LEAST / 2 || width / height > 4 || height / width > 2) return null
    return await newsprint(source, size, 'attention')
  } catch (error) {
    console.error('[paper] picture not printed:', error instanceof Error ? error.message : error)
    return null
  }
}

/** Values along a line, for a graph. The middle of each step is the middle of its column, so bars with as many columns line up below it. The baseline is the lower edge. */
export async function drawLine(values: number[]): Promise<Buffer> {
  const { width, height } = SIZES.graph
  const top = Math.max(...values) || 1
  // Room for half the line's weight, and for the dots
  const [up, down] = [12, 4]
  const points = values.map((value, i) => ({ x: ((i + 0.5) / values.length) * width, y: height - down - (value / top) * (height - up - down) }))
  const line = points.map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const [first, last] = [points[0], points[points.length - 1]]
  const dots = [points[values.lastIndexOf(Math.max(...values))], last].map(({ x, y }) => `<circle cx="${x}" cy="${y}" r="9" fill="${INK}" stroke="${PAPER}" stroke-width="4"/>`)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${PAPER}"/><polygon points="${first.x},${height} ${line} ${last.x},${height}" fill="${INK}" fill-opacity="0.09"/><polyline points="${line}" fill="none" stroke="${INK}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>${dots.join('')}</svg>`
  return sharp(Buffer.from(svg)).png({ palette: true, colours: 32, compressionLevel: 9 }).toBuffer()
}

/** A scene from up to three icons, the first one large in the middle */
export async function drawScene(icons: Icon[], size: Size): Promise<Buffer> {
  const { width, height } = SIZES[size]
  const place = (icon: Icon, center: number, tall: number, weight: number) => {
    const scale = tall / 24
    return `<g transform="translate(${center - tall / 2} ${height * 0.915 - tall}) scale(${scale})" fill="#fff" stroke="#000" stroke-width="${weight}" stroke-linecap="round" stroke-linejoin="round">${ICONS[icon]}</g>`
  }
  const [main, ...sides] = icons
  const body = [
    ...sides.slice(0, 2).map((icon, i) => place(icon, width * (i === 0 ? 0.16 : 0.84), height * 0.36, 1.3)),
    ...(main ? [place(main, width / 2, height * 0.76, 1)] : []),
  ].join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#777"/><stop offset="0.8" stop-color="#eee"/><stop offset="1" stop-color="#fff"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#sky)"/><rect y="${height * 0.9}" width="100%" height="${height * 0.1}" fill="#000"/>${body}</svg>`
  return newsprint(Buffer.from(svg), size)
}
