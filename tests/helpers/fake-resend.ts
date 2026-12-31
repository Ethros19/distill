/** Enough of Resend's API, in memory, to check what Distill asks of it */
export interface FakeBroadcast {
  id: string
  status: string
  scheduled_at: string | null
  sent_at: string | null
  [field: string]: unknown
}
type Contact = { id: string; email: string; first_name?: string | null; last_name?: string | null; unsubscribed: boolean; segments: string[] }

export function fakeResend() {
  let next = 1
  const id = (kind: string) => `${kind}-${next++}`
  const state = {
    segments: [] as { id: string; name: string }[],
    topics: [] as { id: string; [field: string]: unknown }[],
    contacts: [] as Contact[],
    broadcasts: [] as FakeBroadcast[],
    /** Broadcasts that were told to go out, with who was on the list */
    sent: [] as { id: string; to: string[] }[],
    emails: [] as { to: string; subject: string; html: string }[],
    /** A key that can only send emails */
    restricted: false,
    segmentLimit: Infinity,
    calls: [] as string[],
    /** What people were signed up to or taken off */
    subscriptions: [] as unknown[],
  }
  const fail = (status: number, name: string, message: string) => ({ status, json: { statusCode: status, name, message } })
  const ok = (json: unknown) => ({ status: 200, json })

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function handle(method: string, url: string, body: any): { status: number; json: unknown } {
    const { pathname, searchParams } = new URL(url, 'http://resend')
    const [kind, key, sub, subKey] = pathname.split('/').slice(1).map(decodeURIComponent)
    state.calls.push(`${method} ${pathname}`)
    if (kind === 'emails') {
      const batch = Array.isArray(body) ? body : [body]
      state.emails.push(...batch)
      return ok({ data: batch.map(() => ({ id: id('email') })), id: id('email') })
    }
    if (state.restricted) return fail(401, 'restricted_api_key', 'This API key is restricted to only send emails.')
    const missing = fail(404, 'not_found', `${kind} not found`)

    if (kind === 'segments' && sub !== 'contacts') {
      if (method === 'POST') {
        if (state.segments.length >= state.segmentLimit) return fail(403, 'validation_error', 'You have reached your segments limit.')
        state.segments.push({ id: id('segment'), name: body.name })
        return ok(state.segments.at(-1))
      }
      if (!key) return ok({ object: 'list', has_more: false, data: state.segments })
      const found = state.segments.find((s) => s.id === key)
      return found ? ok(found) : missing
    }
    if (kind === 'topics') {
      if (body?.name?.length > 50) return fail(422, 'validation_error', 'The `name` field must not have more than 50 characters.')
      if (method === 'POST') state.topics.push({ id: id('topic'), ...body })
      const found = method === 'POST' ? state.topics.at(-1) : state.topics.find((t) => t.id === key)
      return found ? ok(found) : missing
    }
    if (kind === 'contacts' || kind === 'segments') {
      const contact = state.contacts.find((c) => c.id === key || c.email === key)
      if (kind === 'contacts' && sub === 'segments') {
        if (!contact) return missing
        contact.segments = method === 'DELETE' ? contact.segments.filter((s) => s !== subKey) : [...new Set([...contact.segments, subKey])]
        return ok({ id: contact.id })
      }
      if (kind === 'contacts' && sub === 'topics') {
        if (!contact) return missing
        state.subscriptions.push({ email: contact.email, topics: Array.isArray(body) ? body : body.topics })
        return ok({ id: contact.id })
      }
      if (kind === 'contacts' && method === 'GET' && key) return contact ? ok(contact) : missing
      if (method === 'PATCH') {
        if (!contact) return missing
        for (const [field, value] of Object.entries(body)) if (value !== undefined) Object.assign(contact, { [field]: value })
        return ok({ id: contact.id })
      }
      if (method === 'POST') {
        state.contacts.push({ id: id('contact'), email: body.email, first_name: body.first_name, last_name: body.last_name, unsubscribed: body.unsubscribed ?? false, segments: body.segments.map((s: { id: string }) => s.id) })
        return ok({ id: state.contacts.at(-1)!.id })
      }
      const segment = kind === 'segments' ? key : (searchParams.get('segment_id') ?? searchParams.get('segmentId'))
      const all = state.contacts.filter((c) => c.segments.includes(segment!))
      const start = searchParams.get('after') ? all.findIndex((c) => c.id === searchParams.get('after')) + 1 : 0
      const limit = Number(searchParams.get('limit') ?? 20)
      return ok({ object: 'list', has_more: start + limit < all.length, data: all.slice(start, start + limit) })
    }
    if (kind === 'broadcasts') {
      if (method === 'POST' && !key) {
        if (body.name?.length > 70) return fail(422, 'validation_error', 'The `name` field must not have more than 70 characters.')
        state.broadcasts.push({ id: id('broadcast'), status: 'draft', scheduled_at: null, sent_at: null, ...body })
        // Asking to send while creating is the one thing that must never happen
        if (body.send) state.sent.push({ id: state.broadcasts.at(-1)!.id, to: ['sent on creation'] })
        return ok({ id: state.broadcasts.at(-1)!.id })
      }
      if (method === 'GET' && !key) {
        // Newest first, without its subject or content
        const all = [...state.broadcasts].reverse()
        const start = searchParams.get('after') ? all.findIndex((b) => b.id === searchParams.get('after')) + 1 : 0
        const limit = Number(searchParams.get('limit') ?? 20)
        const data = all.slice(start, start + limit).map(({ id, name, segment_id, status, scheduled_at, sent_at }) => ({ id, name, segment_id, status, scheduled_at, sent_at }))
        return ok({ object: 'list', has_more: start + limit < all.length, data })
      }
      const found = state.broadcasts.find((b) => b.id === key)
      if (!found) return missing
      if (sub === 'send') {
        const to = state.contacts.filter((c) => !c.unsubscribed && c.segments.includes(found.segment_id as string)).map((c) => c.email)
        state.sent.push({ id: found.id, to })
        Object.assign(found, body?.scheduled_at ? { status: 'scheduled', scheduled_at: body.scheduled_at } : { status: 'sent', sent_at: new Date().toISOString() })
      } else if (method === 'PATCH') {
        for (const [field, value] of Object.entries(body)) if (value !== undefined) found[field] = value
      } else if (method === 'DELETE') {
        state.broadcasts = state.broadcasts.filter((b) => b !== found)
        return ok({ object: 'broadcast', id: found.id, deleted: true })
      }
      return ok(found)
    }
    return missing
  }
  return { state, handle }
}
