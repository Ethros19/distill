import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { LINKS_MAX, sameTopic } from '@/lib/product-links'
import { PICTURE_ID } from '@/lib/product-picture'
import { saveProductLinks } from '@/lib/product-pages'
import { WebsiteScanError, parseWebsite } from '@/lib/website-scan'

export const maxDuration = 60

const Schema = z.object({ links: z.array(z.object({ name: z.string().trim().min(1).max(300), url: z.string().trim().min(1).max(2000), picture: z.string().regex(PICTURE_ID).optional() })).max(LINKS_MAX) })

/** Replace the list of product pages. Says which ones have moved or gone. */
export async function PUT(request: NextRequest) {
  const parsed = Schema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: `Choose a feature and enter an address for each page, up to ${LINKS_MAX} pages.` }, { status: 422 })
  const { links } = parsed.data
  const twice = links.find((l, i) => links.findIndex((other) => sameTopic(other.name, l.name)) !== i)
  if (twice) return NextResponse.json({ error: `"${twice.name}" is listed twice. Keep one page for it.` }, { status: 422 })
  try {
    return NextResponse.json({ links: await saveProductLinks(links.map(({ name, url, picture }) => ({ name, url: parseWebsite(url).toString(), picture }))) })
  } catch (error) {
    if (error instanceof WebsiteScanError) return NextResponse.json({ error: `One of the pages has an address that won't work. ${error.message}` }, { status: 422 })
    console.error('[product-links] saving failed:', error)
    return NextResponse.json({ error: "The pages weren't saved. Try again." }, { status: 500 })
  }
}
