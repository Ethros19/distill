import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import type { EmailDesign } from './email-design'
import type { Newsletter } from './overview'
import { ICON_NAMES, type Icon } from './graphic-icons'
import { helpPages } from './product-pages'
import type { SeriesMark } from './series'
import { GraphicSchema, describeGraphic, type Graphic } from './story-graphic'
import type { TopicIssue } from './topic-issue'

/** More than this, and none of them stands out */
export const MAX_PICTURES = 3

/**
 * A drawing's address holds everything needed to draw it, so an email that has
 * gone out keeps its pictures whatever changes here. The signature stops other
 * people from making pictures of their own on this site.
 */
const color = z.string().regex(/^#[0-9a-f]{6}$/i)
const PayloadSchema = z.union([z.object({ c: color, g: GraphicSchema }), z.object({ c: color, i: z.enum(ICON_NAMES) })])

function sign(data: string): string | null {
  const secret = process.env.BETTER_AUTH_SECRET
  return secret ? createHmac('sha256', secret).update(`email-graphic:${data}`).digest('base64url').slice(0, 32) : null
}

function pathTo(payload: z.infer<typeof PayloadSchema>): string | null {
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const signature = sign(data)
  return signature && `/email-graphic/${data}.${signature}.png`
}

export const graphicPath = (g: Graphic, color: string): string | null => pathTo({ c: color, g })
/** One icon by itself, to go beside a name */
export const iconPath = (icon: Icon, color: string): string | null => pathTo({ c: color, i: icon })

/** Null for an address that Distill didn't make */
export function readGraphicFile(file: string): { color: string; graphic: Graphic } | { color: string; icon: Icon } | null {
  const [data, signature, type, ...rest] = file.split('.')
  const real = sign(data)
  if (!real || type !== 'png' || rest.length > 0 || signature?.length !== real.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(real))) return null
  try {
    const drawn = PayloadSchema.parse(JSON.parse(Buffer.from(data, 'base64url').toString()))
    return 'g' in drawn ? { color: drawn.c, graphic: drawn.g } : { color: drawn.c, icon: drawn.i }
  } catch {
    return null
  }
}

export interface StoryPicture {
  /** 'photo': someone added it to this story */
  kind: 'drawn' | 'product' | 'photo'
  src: string
  alt: string
}

export interface StoryExtras {
  /** Where the reader can see how the product helps */
  page?: string
  picture?: StoryPicture
}

/** The picture under the opening of an issue about one story: the one someone added, or a drawing */
export function topicPicture({ graphic, photo, photoAlt, headline }: TopicIssue, { newsletter: set, look }: EmailDesign, base: string): StoryPicture | undefined {
  if (photo) return { kind: 'photo', src: `${base}/product-picture/${photo}`, alt: photoAlt || `Picture: ${headline}` }
  const path = set.pictures && graphic ? graphicPath(graphic, look.color) : null
  return path && graphic ? { kind: 'drawn', src: `${base}${path}`, alt: describeGraphic(graphic) } : undefined
}

/** What shows readers which series an issue belongs to. Undefined when it has none, or that one is no longer in the settings. */
export function seriesMark({ series: id }: Pick<TopicIssue, 'series'>, { newsletter: { series }, look }: EmailDesign, base: string): SeriesMark | undefined {
  const found = id && series.find((s) => s.id === id)
  if (!found) return undefined
  const color = found.color ?? look.color
  const path = iconPath(found.icon, color)
  return { name: found.name, color, ...(path ? { icon: `${base}${path}` } : {}) }
}

/** What goes with each story, in order. One that someone added comes first, then a picture of the product, then a drawing. A story has one at most. */
export async function storyExtras(newsletter: Pick<Newsletter, 'items'>, { newsletter: set, look }: EmailDesign, base: string): Promise<StoryExtras[]> {
  const pages = set.help ? await helpPages(newsletter) : []
  const shown = newsletter.items.slice(0, set.stories)
  let left = MAX_PICTURES
  const photos = shown.map(({ title, photo }): StoryPicture | undefined => {
    if (!set.pictures || !photo || left === 0) return undefined
    left--
    return { kind: 'photo', src: `${base}/product-picture/${photo}`, alt: `Picture: ${title}` }
  })
  const products = shown.map((_, i): StoryPicture | undefined => {
    const page = pages[i]
    if (!set.pictures || !page?.picture || photos[i] || left === 0) return undefined
    left--
    return { kind: 'product', src: `${base}/product-picture/${page.picture}`, alt: page.name }
  })
  return shown.map(({ graphic }, i) => {
    const path = set.pictures && graphic && !photos[i] && !products[i] && left > 0 ? graphicPath(graphic, look.color) : null
    if (path) left--
    return { page: pages[i]?.url, picture: photos[i] ?? products[i] ?? (path && graphic ? { kind: 'drawn', src: `${base}${path}`, alt: describeGraphic(graphic) } : undefined) }
  })
}
