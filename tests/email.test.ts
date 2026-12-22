import { describe, it, expect, vi, beforeEach } from 'vitest'

const { send, config, subscribers } = vi.hoisted(() => ({ send: vi.fn(), config: vi.fn(), subscribers: vi.fn() }))

vi.mock('resend', () => ({
  Resend: class {
    batch = { send }
  },
}))
vi.mock('@/lib/integration-config', () => ({ getEmailConfig: () => config() }))

vi.mock('@/lib/subscribers', () => ({ listSubscribers: () => subscribers() }))

import { UNSUBSCRIBE } from '@/lib/digest'
import { sendDigestEmail, sendTestEmail } from '@/lib/email'

const digest = {
  signals: { subject: 'Signals', html: `<body>Private ${UNSUBSCRIBE}</body>` },
  newsletter: { subject: 'News', html: `<body>Public ${UNSUBSCRIBE}</body>`, replyTo: 'hi@acme.example', fromName: 'Acme "Inc" <x>' },
  origin: 'https://distill.example',
}
const ready = { apiKey: 're_test', from: 'Acme <signals@acme.example>' }
const people = [
  { id: 'id-a', email: 'a@acme.example', edition: 'signals', active: true },
  { id: 'id-b', email: 'b@acme.example', edition: 'newsletter', active: true },
]

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  config.mockResolvedValue(ready)
  subscribers.mockResolvedValue(people)
})

describe('sendDigestEmail', () => {
  it('gives each person their own copy and unsubscribe link', async () => {
    send.mockResolvedValueOnce({ data: { data: [{ id: '1' }, { id: '2' }] }, error: null })
    expect(await sendDigestEmail(digest)).toEqual({ sent: true, recipients: ['a@acme.example', 'b@acme.example'] })
    const [first, second] = send.mock.calls[0][0]
    expect(first).toMatchObject({ from: ready.from, to: 'a@acme.example' })
    expect(first.subject).toBe('Signals')
    expect(first.replyTo).toBeUndefined()
    expect(second.replyTo).toBe('hi@acme.example')
    expect(first.html).toContain('https://distill.example/unsubscribe?id=id-a&edition=signals')
    expect(first.html).not.toContain('id-b')
    expect(second.headers['List-Unsubscribe']).toBe('<https://distill.example/api/unsubscribe?id=id-b&edition=newsletter>')
  })

  it('sends each person only the version chosen for them', async () => {
    subscribers.mockResolvedValue([...people, { id: 'id-c', email: 'c@acme.example', edition: 'signals', active: false }, { id: 'id-d', email: 'd@acme.example', edition: 'odd', active: true }])
    send.mockResolvedValueOnce({ data: { data: [] }, error: null })
    await sendDigestEmail(digest)
    const sent = send.mock.calls[0][0].map((m: { to: string; html: string; from: string }) => [m.to, m.html.includes('Private'), m.from])
    expect(sent).toEqual([
      ['a@acme.example', true, ready.from],
      ['b@acme.example', false, '"Acme Inc x" <signals@acme.example>'],
      ['d@acme.example', false, '"Acme Inc x" <signals@acme.example>'],
    ])
  })

  it('sends two separate emails to someone who gets both, each with its own way out', async () => {
    subscribers.mockResolvedValue([{ ...people[0], edition: 'both' }])
    send.mockResolvedValueOnce({ data: { data: [] }, error: null })
    expect((await sendDigestEmail(digest)).recipients).toEqual(['a@acme.example', 'a@acme.example'])
    const [news, signals] = send.mock.calls[0][0]
    expect(news.html).toContain('Public https://distill.example/unsubscribe?id=id-a&edition=newsletter')
    expect(signals.html).toContain('Private https://distill.example/unsubscribe?id=id-a&edition=signals')
  })

  it('never falls back to Signals when there is no newsletter', async () => {
    send.mockResolvedValueOnce({ data: { data: [] }, error: null })
    expect((await sendDigestEmail({ ...digest, newsletter: null })).recipients).toEqual(['a@acme.example'])
  })

  it('reports one refused address and still counts the rest', async () => {
    send.mockResolvedValueOnce({ data: { data: [{ id: '1' }], errors: [{ index: 1, message: 'bad address' }] }, error: null })
    expect(await sendDigestEmail(digest)).toEqual({ sent: true, recipients: ['a@acme.example'], error: 'b@acme.example: bad address' })
  })

  it('splits long lists into batches of 100', async () => {
    subscribers.mockResolvedValue(Array.from({ length: 150 }, (_, n) => ({ id: `${n}`, email: `p${n}@acme.example`, edition: 'newsletter', active: true })))
    send.mockResolvedValue({ data: { data: [] }, error: null })
    expect((await sendDigestEmail(digest)).recipients).toHaveLength(150)
    expect(send.mock.calls.map(([batch]) => batch.length)).toEqual([100, 50])
  })

  it('does nothing when nobody gets it', async () => {
    subscribers.mockResolvedValue([])
    expect(await sendDigestEmail(digest)).toEqual({ sent: false, recipients: [] })
    expect(send).not.toHaveBeenCalled()
  })

  it.each([
    ['key', { apiKey: null }, /API key/],
    ['sender', { from: null }, /sender address/],
  ])('says so when there is no %s, instead of trying a placeholder', async (_name, missing, message) => {
    config.mockResolvedValue({ ...ready, ...missing })
    const result = await sendDigestEmail(digest)
    expect(result.sent).toBe(false)
    expect(result.error).toMatch(message)
    expect(send).not.toHaveBeenCalled()
  })

  it('reports an email Resend refused in its reply', async () => {
    send.mockResolvedValueOnce({ data: null, error: { message: 'domain is not verified' } })
    expect(await sendDigestEmail(digest)).toMatchObject({ sent: false, error: 'domain is not verified' })
  })

  it('reports a failed request without throwing', async () => {
    send.mockRejectedValueOnce(new Error('network down'))
    expect(await sendDigestEmail(digest)).toMatchObject({ sent: false, error: 'network down' })
  })
})

describe('sendTestEmail', () => {
  it('goes only to the addresses given, marked as a test', async () => {
    send.mockResolvedValueOnce({ data: { data: [] }, error: null })
    const result = await sendTestEmail([digest.newsletter, digest.signals], ['me@acme.example'], 'https://distill.example')
    expect(result).toEqual({ sent: true, recipients: ['me@acme.example', 'me@acme.example'] })
    expect(subscribers).not.toHaveBeenCalled()
    const sent = send.mock.calls[0][0]
    expect(sent.map((m: { subject: string }) => m.subject)).toEqual(['[Test] News', '[Test] Signals'])
    expect(sent[0].html).not.toContain(UNSUBSCRIBE)
  })
})
