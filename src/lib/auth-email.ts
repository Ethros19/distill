import { Resend } from 'resend'
import { getEmailConfig } from './integration-config'

/** Outside production, a code can be read from the server log instead of an email */
const canLogCodes = () => process.env.NODE_ENV !== 'production'

const escape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export async function canSendCodes(): Promise<boolean> {
  const { apiKey, from } = await getEmailConfig()
  return Boolean(apiKey && from) || canLogCodes()
}

async function send(to: string, subject: string, text: string, html: string): Promise<void> {
  const { apiKey, from } = await getEmailConfig()
  if (!apiKey || !from) throw new Error('Email is not set up: a Resend API key and a sender address are needed')
  // Resend reports a refused email in the reply rather than by throwing
  const { error } = await new Resend(apiKey).emails.send({ from, to, subject, text, html })
  if (error) throw new Error(error.message)
}

export async function sendSignInCode(email: string, code: string): Promise<void> {
  const { apiKey, from } = await getEmailConfig()
  if ((!apiKey || !from) && canLogCodes()) {
    console.log(`[auth] sign-in code for ${email}: ${code}`)
    return
  }
  await send(
    email,
    `${code} is your Distill sign-in code`,
    `Your sign-in code is ${code}. It works once and expires in 10 minutes.\n\nIf you didn't ask for it, ignore this email.`,
    `<p>Your sign-in code is:</p><p style="font-size:28px;font-weight:600;letter-spacing:6px">${code}</p><p>It works once and expires in 10 minutes.</p><p style="color:#666">If you didn't ask for it, ignore this email.</p>`,
  )
}

export async function sendWelcome(to: string, opts: { invitedBy: string; company: string; origin: string }): Promise<void> {
  const link = `${opts.origin}/login?email=${encodeURIComponent(to)}`
  const intro = `${opts.invitedBy} added you to ${opts.company} on Distill.`
  await send(
    to,
    `You've been added to ${opts.company} on Distill`.replace(/[\r\n]+/g, ' '),
    `${intro}\n\nSign in here: ${link}\n\nThere's no password. We'll email you a code each time you sign in.`,
    `<p>${escape(intro)}</p><p><a href="${escape(link)}">Sign in to Distill</a></p><p>There's no password. We'll email you a code each time you sign in.</p>`,
  )
}
