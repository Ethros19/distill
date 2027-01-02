import { Resend, type ErrorResponse } from 'resend'
import { getEmailConfig } from './integration-config'

/** How Distill talks to Resend about newsletters */

/** A reason that can be shown to the person using Distill */
export class NewsletterError extends Error {}

/** How Distill's own broadcasts can be told from others in the same Resend account */
export const NAME_START = 'Newsletter: '

export async function connect(): Promise<{ resend: Resend; from: string }> {
  const { apiKey, from } = await getEmailConfig()
  if (!apiKey) throw new NewsletterError('Add a Resend API key on the Integrations page first.')
  if (!from) throw new NewsletterError('Add a sender address on the Integrations page first.')
  return { resend: new Resend(apiKey), from }
}

type Reply<T> = { data: T; error: null } | { data: null; error: ErrorResponse }

/** Resend reports problems in its reply. Waits and tries again when it says to slow down. Null when there is no such thing. */
export async function find<T>(request: () => Promise<Reply<T>>): Promise<T | null> {
  for (let attempt = 1; ; attempt++) {
    const { data, error } = await request()
    if (!error) return data
    if (error.name === 'not_found' || error.statusCode === 404) return null
    if (error.name === 'rate_limit_exceeded' && attempt < 5) {
      await new Promise((done) => setTimeout(done, attempt * 500))
      continue
    }
    if (error.name === 'restricted_api_key') {
      throw new NewsletterError("Distill's Resend key can only send emails. Create one with Full access in Resend, and save it on the Integrations page.")
    }
    throw new NewsletterError(`Resend said: ${error.message}`)
  }
}

export async function call<T>(request: () => Promise<Reply<T>>): Promise<T> {
  const data = await find(request)
  if (data === null) throw new NewsletterError("Resend couldn't find that. Reload the page and try again.")
  return data
}

export type Listed = Awaited<ReturnType<typeof allBroadcasts>>[number]

/** Every broadcast in the account, also the ones that have nothing to do with Distill. The list has no subjects or content. */
export async function allBroadcasts(resend: Resend) {
  const list = (after?: string) => call(() => resend.broadcasts.list({ limit: 100, ...(after ? { after } : {}) }))
  const all = []
  for (let page = await list(); ; page = await list(all.at(-1)!.id)) {
    all.push(...page.data)
    if (!page.has_more || page.data.length === 0) return all
  }
}
