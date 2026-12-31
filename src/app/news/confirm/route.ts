import { NAME_MAX, confirmForm, renderMessage } from '@/lib/news-html'
import { joinList } from '@/lib/newsletter'
import { notFound, openPage, page } from '@/lib/news-response'
import { readToken } from '@/lib/sign-up'
import { getEmailDesign } from '@/lib/weekly-email'

// Read on every request: at build time the page may be off
export const dynamic = 'force-dynamic'

const OLD = ['That link has expired', 'Links work for seven days. Sign up again to get a new one.'] as const

/** A stranger types this and it goes in an email, so nothing that could be code or a placeholder there */
const cleanName = (typed: unknown) => String(typed ?? '').replace(/[<>{}\p{C}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim()

/** Mail apps open links to check them, so opening this one only shows a button */
export async function GET(request: Request) {
  const view = await openPage(request)
  if (!view) return notFound()
  const token = new URL(request.url).searchParams.get('t') ?? ''
  const email = await readToken(token)
  if (!email) return page(renderMessage(view, ...OLD), { status: 410 })
  return page(renderMessage(view, 'One last step', `Send ${view.name} to ${email}?`, confirmForm(view, token)))
}

export async function POST(request: Request) {
  const view = await openPage(request)
  if (!view) return notFound()
  const form = await request.formData().catch(() => null)
  const email = await readToken(String(form?.get('t') ?? ''))
  if (!email) return page(renderMessage(view, ...OLD), { status: 410 })
  try {
    if ((await joinList(email, cleanName(form?.get('firstName')))) === 'joined') return page(renderMessage(view, "You're on the list", `The next issue of ${view.name} will come to ${email}.`))
    const { replyTo } = (await getEmailDesign()).newsletter
    return page(renderMessage(view, 'We need to hear from you', `${email} unsubscribed from all of our email before, so we haven't added it. ${replyTo ? `To change that, write to ${replyTo}.` : 'To change that, get in touch with us.'}`))
  } catch (error) {
    console.error('[news] sign-up failed:', error)
    return page(renderMessage(view, "That didn't work", "We couldn't add you just now. Please open the link again in a few minutes."), { status: 503 })
  }
}
