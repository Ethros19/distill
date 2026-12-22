import { NextRequest, NextResponse } from 'next/server'
import { removeReader } from '@/lib/newsletter'
import { findSubscriber, unsubscribe } from '@/lib/subscribers'

/**
 * Stop a weekly email. Open to anyone holding the link from their own email:
 * mail apps post here for their Unsubscribe button, and /unsubscribe posts its form.
 */
export async function POST(request: NextRequest) {
  const id = request.nextUrl.searchParams.get('id') ?? ''
  const subscriber = await findSubscriber(id)
  // Newsletters sent before it moved to Resend link here too
  if (subscriber && request.nextUrl.searchParams.get('edition') === 'newsletter') await removeReader(subscriber.email)
  else if (subscriber) await unsubscribe(subscriber.email)

  // Mail apps need a plain answer; people get a page
  const oneClick = (await request.text()).includes('List-Unsubscribe=One-Click')
  return oneClick
    ? new NextResponse(null, { status: 200 })
    : NextResponse.redirect(new URL('/unsubscribe?done=1', request.url), 303)
}

/** Links get opened by scanners, so opening one only leads to the page with the button */
export async function GET(request: NextRequest) {
  const url = new URL('/unsubscribe', request.url)
  for (const key of ['id', 'edition']) url.searchParams.set(key, request.nextUrl.searchParams.get(key) ?? '')
  return NextResponse.redirect(url)
}
