import { Resend } from 'resend'
import { getEmailConfig } from './integration-config'
import { buildInvite, type Invite } from './invite'
import { getEmailBrand, getEmailDesign } from './weekly-email'

/** Outside production, a code can be read from the server log instead of an email */
const canLogCodes = () => process.env.NODE_ENV !== 'production'

export async function canSendCodes(): Promise<boolean> {
  const { apiKey, from } = await getEmailConfig()
  return Boolean(apiKey && from) || canLogCodes()
}

async function send(to: string, subject: string, text: string, html: string, replyTo?: string): Promise<void> {
  const { apiKey, from } = await getEmailConfig()
  if (!apiKey || !from) throw new Error('Email is not set up: a Resend API key and a sender address are needed')
  // Resend reports a refused email in the reply rather than by throwing
  const { error } = await new Resend(apiKey).emails.send({ from, to, subject, text, html, ...(replyTo ? { replyTo } : {}) })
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

/** The invite, in the colours and logo of the weekly emails. A reply goes to the person who added them. */
export async function sendInvite(invite: Invite, replyTo: string): Promise<void> {
  const [design, brand] = await Promise.all([getEmailDesign(), getEmailBrand(invite.origin)])
  const { subject, text, html } = buildInvite(invite, design, brand)
  await send(invite.to, subject, text, html, replyTo)
}
