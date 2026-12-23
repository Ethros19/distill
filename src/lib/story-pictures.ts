import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import type { EmailDesign } from './email-design'
import type { Newsletter } from './overview'
import { helpPages } from './product-pages'
import { GraphicSchema, describeGraphic, type Graphic } from './story-graphic'

/** More than this, and none of them stands out */
export const MAX_PICTURES = 3

/**
 * A drawing's address holds everything needed to draw it, so an email that has
 * gone out keeps its pictures whatever changes here. The signature stops other
 * people from making pictures of their own on this site.
 */
const PayloadSchema = z.object({ c: z.string().regex(/^#[0-9a-f]{6}$/i), g: GraphicSchema })

function sign(data: string): string | null {
  const secret = process.env.BETTER_AUTH_SECRET
  return secret ? createHmac('sha256', secret).update(`email-graphic:${data}`).digest('base64url').slice(0, 32) : null
}

export function graphicPath(g: Graphic, color: string): string | null {
  const data = Buffer.from(JSON.stringify({ c: color, g })).toString('base64url')
  const signature = sign(data)
  return signature && `/email-graphic/${data}.${signature}.png`
}

/** Null for an address that Distill didn't make */
export function readGraphicFile(file: string): { graphic: Graphic; color: string } | null {
  const [data, signature, type, ...rest] = file.split('.')
  const real = sign(data)
  if (!real || type !== 'png' || rest.length > 0 || signature?.length !== real.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(real))) return null
  try {
    const { c, g } = PayloadSchema.parse(JSON.parse(Buffer.from(data, 'base64url').toString()))
    return { graphic: g, color: c }
  } catch {
    return null
  }
}

export interface StoryPicture {
  kind: 'drawn' | 'product'
  src: string
  alt: string
}

export interface StoryExtras {
  /** Where the reader can see how the product helps */
  page?: string
  picture?: StoryPicture
}

/** What goes with each story, in order. A picture of the product comes before a drawing, and a story has one at most. */
export async function storyExtras(newsletter: Pick<Newsletter, 'items'>, { newsletter: set, look }: EmailDesign, base: string): Promise<StoryExtras[]> {
  const pages = set.help ? await helpPages(newsletter) : []
  const shown = newsletter.items.slice(0, set.stories)
  let left = MAX_PICTURES
  const products = shown.map((_, i): StoryPicture | undefined => {
    const page = pages[i]
    if (!set.pictures || !page?.picture || left === 0) return undefined
    left--
    return { kind: 'product', src: `${base}/product-picture/${page.picture}`, alt: page.name }
  })
  return shown.map(({ graphic }, i) => {
    const path = set.pictures && graphic && !products[i] && left > 0 ? graphicPath(graphic, look.color) : null
    if (path) left--
    return { page: pages[i]?.url, picture: products[i] ?? (path && graphic ? { kind: 'drawn', src: `${base}${path}`, alt: describeGraphic(graphic) } : undefined) }
  })
}
