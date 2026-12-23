import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { and, like, lt, sql } from 'drizzle-orm'
import { auth } from './auth'
import { authRateLimits } from './auth-schema'
import { db } from './db'
import { sendNotice } from './email'
import { getEmailDesign } from './weekly-email'

/**
 * Signing up on the newsletter's public page. An address only joins the list
 * once someone opens the email sent to it and says yes, so nobody can sign up
 * someone else, and nothing is stored before that.
 */

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const VALID_FOR = 7 * DAY
const KEY = 'signup:'

const hash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 32)
const sign = async (body: string) => createHmac('sha256', (await auth.$context).secret).update(`newsletter-sign-up:${body}`).digest('base64url')

export async function makeToken(email: string, now = Date.now()): Promise<string> {
  const body = Buffer.from(JSON.stringify([email, now + VALID_FOR])).toString('base64url')
  return `${body}.${await sign(body)}`
}

/** The address a link was sent to, or null when it wasn't made here or is too old */
export async function readToken(token: string, now = Date.now()): Promise<string | null> {
  const [body, mark] = token.split('.')
  if (!body || !mark) return null
  const [given, real] = [Buffer.from(mark), Buffer.from(await sign(body))]
  if (given.length !== real.length || !timingSafeEqual(given, real)) return null
  const [email, until] = JSON.parse(Buffer.from(body, 'base64url').toString())
  return until > now ? email : null
}

/** Counts one use, and says whether it is within the limit. One statement, so requests at the same moment can't slip past. */
async function within(what: string, max: number, window: number): Promise<boolean> {
  const now = Date.now()
  const over = sql`${authRateLimits.lastRequest} < ${now - window}`
  const [row] = await db
    .insert(authRateLimits)
    .values({ id: crypto.randomUUID(), key: KEY + what, count: 1, lastRequest: now })
    .onConflictDoUpdate({
      target: authRateLimits.key,
      set: { count: sql`case when ${over} then 1 else ${authRateLimits.count} + 1 end`, lastRequest: sql`case when ${over} then ${now} else ${authRateLimits.lastRequest} end` },
    })
    .returning({ count: authRateLimits.count })
  return row.count <= max
}

/** Sends the email that asks "was this you?" */
export async function askToConfirm(address: string, ip: string, view: { base: string; name: string; company: string }): Promise<'sent' | 'busy' | 'failed'> {
  const email = address.trim().toLowerCase()
  // Someone who asks again and again has the email already. Saying so would tell a stranger too much.
  if (!(await within(`email:${hash(email)}`, 3, DAY))) return 'sent'
  // Visitors through a company's own site can share an address, so this one is generous
  if (!(await within(`ip:${hash(ip)}`, 30, HOUR)) || !(await within('all', 300, DAY))) return 'busy'
  const { newsletter } = await getEmailDesign()
  const { sent } = await sendNotice([email], {
    subject: `Please confirm: ${view.name}`,
    lines: [`Someone, hopefully you, asked to get ${view.name} at this address.`, "Open the link below to say yes. If it wasn't you, ignore this email and nothing will happen."],
    link: `${view.base}/confirm?t=${await makeToken(email)}`,
    label: 'Yes, sign me up',
    fromName: newsletter.senderName || view.company || view.name,
    replyTo: newsletter.replyTo,
  })
  return sent ? 'sent' : 'failed'
}

/** Forget old counts (called daily) */
export async function cleanSignUps(): Promise<void> {
  await db.delete(authRateLimits).where(and(like(authRateLimits.key, `${KEY}%`), lt(authRateLimits.lastRequest, Date.now() - DAY)))
}
