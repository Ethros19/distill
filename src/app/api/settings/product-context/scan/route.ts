import { NextRequest, NextResponse } from 'next/server'
import { recheckProductLinks } from '@/lib/product-pages'
import { WebsiteScanError, clearProposal, scanWebsite } from '@/lib/website-scan'

export const maxDuration = 180

/** Read the company's website and propose a new description. Nothing is applied. */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const website = typeof body?.website === 'string' ? body.website : ''
  if (!website.trim()) return NextResponse.json({ error: 'Enter your website address first.' }, { status: 422 })
  try {
    // First, so a page that has gone gets a new suggestion
    const links = await recheckProductLinks()
    return NextResponse.json({ state: await scanWebsite({ website, force: true }), links })
  } catch (error) {
    if (error instanceof WebsiteScanError) return NextResponse.json({ error: error.message }, { status: 422 })
    console.error('Website scan failed:', error)
    return NextResponse.json({ error: "Couldn't compare the website with your description. Try again." }, { status: 502 })
  }
}

/** Turn the waiting proposal down */
export async function DELETE() {
  await clearProposal()
  return NextResponse.json({ ok: true })
}
