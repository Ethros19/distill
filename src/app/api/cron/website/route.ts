import { NextRequest, NextResponse } from 'next/server'
import { hasBearer } from '@/lib/cron-auth'
import { recheckProductLinks } from '@/lib/product-pages'
import { scanWebsite } from '@/lib/website-scan'

export const maxDuration = 180

/** Weekly: see if the company's website says something new about the product, and if the product pages are still there */
export async function GET(request: NextRequest) {
  if (!hasBearer(request, process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  // On its own, since links can be saved without a website
  const links = await recheckProductLinks().catch((error) => {
    console.error('Product page check failed:', error)
    return []
  })
  const gone = links.filter((l) => l.gone).length
  try {
    const state = await scanWebsite()
    return NextResponse.json(state ? { pages: state.pages, proposed: Boolean(state.proposal), gone } : { skipped: 'no website set', gone })
  } catch (error) {
    console.error('Website cron failed:', error)
    return NextResponse.json({ error: 'Website check failed' }, { status: 500 })
  }
}
