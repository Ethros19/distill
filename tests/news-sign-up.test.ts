import { beforeEach, describe, expect, it, vi } from 'vitest'

const { state, sendNotice, joinList } = vi.hoisted(() => ({ state: { on: true, counts: new Map<string, number>() }, sendNotice: vi.fn(), joinList: vi.fn() }))
vi.mock('@/lib/auth', () => ({ auth: { $context: Promise.resolve({ secret: 'test-secret' }) } }))
vi.mock('@/lib/db', () => ({
  db: {
    insert: () => ({
      values: ({ key }: { key: string }) => ({
        onConflictDoUpdate: () => ({
          returning: async () => {
            state.counts.set(key, (state.counts.get(key) ?? 0) + 1)
            return [{ count: state.counts.get(key) }]
          },
        }),
      }),
    }),
  },
}))
vi.mock('@/lib/email', () => ({ sendNotice }))
vi.mock('@/lib/newsletter', () => ({ joinList }))
vi.mock('@/lib/weekly-email', () => ({ getEmailDesign: async () => ({ newsletter: { senderName: '', replyTo: 'hi@acme.example' } }) }))
vi.mock('@/lib/page-store', () => ({ getPage: async () => ({ on: state.on }) }))
vi.mock('@/lib/issues', async () => {
  const { EmailDesignSchema } = await import('@/lib/email-design')
  const { PageSettingsSchema } = await import('@/lib/newsletter-page')
  return { newsView: async () => ({ page: PageSettingsSchema.parse({}), base: 'https://acme.example/news', name: 'Gardens', company: 'Acme', look: EmailDesignSchema.parse({}).look, logo: null, photo: null }) }
})

import { GET as openLink, POST as confirm } from '@/app/news/confirm/route'
import { POST as join } from '@/app/news/join/route'
import { makeToken, readToken } from '@/lib/sign-up'

const form = (path: string, fields: Record<string, string>, ip = '1.1.1.1') =>
  new Request(`https://distill.example/news/${path}`, { method: 'POST', body: new URLSearchParams(fields), headers: { 'x-forwarded-for': ip } })
const text = async (r: Response) => (await r.text()).match(/<h1>(.*?)<\/h1>/)?.[1]
const link = () => new URL(sendNotice.mock.calls[0][1].link)

beforeEach(() => {
  state.on = true
  state.counts.clear()
  sendNotice.mockReset().mockResolvedValue({ sent: true })
  joinList.mockReset().mockResolvedValue('joined')
})

describe('signing up', () => {
  it('adds nobody until they open the email and say yes', async () => {
    expect(await text(await join(form('join', { email: ' Ana@x.example ' })))).toBe('Check your email')
    expect(sendNotice.mock.calls[0]).toEqual([['ana@x.example'], expect.objectContaining({ fromName: 'Acme', replyTo: 'hi@acme.example' })])
    expect(link().href).toMatch(/^https:\/\/acme\.example\/news\/confirm\?t=/)
    // A mail app checking the link
    expect(await text(await openLink(new Request(link())))).toBe('One last step')
    expect(joinList).not.toHaveBeenCalled()
    expect(await text(await confirm(form('confirm', { t: link().searchParams.get('t')! })))).toBe("You&#39;re on the list")
    expect(joinList).toHaveBeenCalledWith('ana@x.example', '')
  })

  it('asks for a first name on the last step, and never lets it be code', async () => {
    const t = await makeToken('ana@x.example')
    expect(await (await openLink(new Request(`https://distill.example/news/confirm?t=${t}`))).text()).toContain('name="firstName"')
    const given = async (firstName: string) => {
      await confirm(form('confirm', { t, firstName }))
      return joinList.mock.lastCall![1]
    }
    expect(await given("  Zoë  Anne-Marie O'Neil ")).toBe("Zoë Anne-Marie O'Neil")
    expect(await given('<b>{{{contact.email}}}</b>\r\n')).toBe('b contact.email /b')
    expect(await given('x'.repeat(500))).toHaveLength(60)
  })

  it('marks their address, so Cloudflare shows it to them', async () => {
    const t = await makeToken('ana@x.example')
    for (const answer of [await join(form('join', { email: 'ana@x.example' })), await openLink(new Request(`https://distill.example/news/confirm?t=${t}`)), await confirm(form('confirm', { t }))]) {
      expect(await answer.text()).toMatch(/<!--email_off-->[^<]*ana@x\.example[^<]*<!--\/email_off-->/)
    }
  })

  it('refuses a link that was changed, made up or is too old', async () => {
    const good = await makeToken('ana@x.example')
    const other = Buffer.from(JSON.stringify(['boss@x.example', Date.now() + 1e9])).toString('base64url')
    for (const t of ['', 'x', 'a.b', `${other}.${good.split('.')[1]}`, `${good}x`, await makeToken('ana@x.example', Date.now() - 8 * 86_400_000)]) {
      expect((await confirm(form('confirm', { t }))).status).toBe(410)
    }
    expect(joinList).not.toHaveBeenCalled()
    expect(await readToken(good)).toBe('ana@x.example')
  })

  it('tells someone who left everything how to come back, and does not add them', async () => {
    joinList.mockResolvedValue('left')
    const page = await (await confirm(form('confirm', { t: await makeToken('ana@x.example') }))).text()
    expect(page).toContain('write to hi@acme.example')
  })

  it('sends one address three emails a day at most, without saying so', async () => {
    for (let n = 0; n < 6; n++) expect(await text(await join(form('join', { email: 'ana@x.example' }, `1.1.1.${n}`)))).toBe('Check your email')
    expect(sendNotice).toHaveBeenCalledTimes(3)
  })

  it('slows down a flood', async () => {
    let last!: Response
    for (let n = 0; n < 31; n++) last = await join(form('join', { email: `p${n}@x.example` }))
    expect([last.status, sendNotice.mock.calls.length]).toEqual([503, 30])
  })

  it('ignores robots and refuses what is not an address', async () => {
    expect(await text(await join(form('join', { email: 'bot@x.example', website: 'spam' })))).toBe('Check your email')
    expect((await join(form('join', { email: 'nope' }))).status).toBe(422)
    expect(sendNotice).not.toHaveBeenCalled()
  })

  it('says when the email could not be sent', async () => {
    sendNotice.mockResolvedValue({ sent: false })
    expect((await join(form('join', { email: 'ana@x.example' }))).status).toBe(503)
  })

  it('is closed while the page is off', async () => {
    state.on = false
    expect([(await join(form('join', { email: 'ana@x.example' }))).status, (await confirm(form('confirm', { t: await makeToken('ana@x.example') }))).status]).toEqual([404, 404])
    expect([sendNotice.mock.calls.length, joinList.mock.calls.length]).toEqual([0, 0])
  })
})
