import { z } from 'zod'
import { renderMessage } from '@/lib/news-html'
import { notFound, openPage, page } from '@/lib/news-response'
import { askToConfirm } from '@/lib/sign-up'

// Read on every request: at build time the page may be off
export const dynamic = 'force-dynamic'

const Email = z.email().max(254)

/** The sign-up form. Sends one email, and puts nobody on the list: see ../confirm. */
export async function POST(request: Request) {
  const view = await openPage(request)
  if (!view) return notFound()
  const form = await request.formData().catch(() => null)
  const email = Email.safeParse(String(form?.get('email') ?? '').trim())
  if (!email.success) return page(renderMessage(view, 'Check the address', "That doesn't look like an email address. Go back and try again."), { status: 422 })
  // The same whether or not the address is already on the list
  const sent = page(renderMessage(view, 'Check your email', `We've sent a link to ${email.data}. Open it to confirm, and you're on the list.`))
  // A box that people don't see and form-filling robots do
  if (form?.get('website')) return sent
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'unknown'
  const result = await askToConfirm(email.data, ip, view)
  if (result === 'sent') return sent
  return page(renderMessage(view, "That didn't work", result === 'busy' ? 'A lot of people are signing up right now. Please try again in an hour.' : "We couldn't send the email. Please try again in a few minutes."), { status: 503 })
}

/** Where the form's page ends up when it is reloaded or shared */
export async function GET(request: Request) {
  const view = await openPage(request)
  return view ? Response.redirect(view.base) : notFound()
}
