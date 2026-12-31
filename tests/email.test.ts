import { describe, it, expect, vi, beforeEach } from 'vitest'

const { send, sendOne, config, subscribers } = vi.hoisted(() => ({ send: vi.fn(), sendOne: vi.fn(), config: vi.fn(), subscribers: vi.fn() }))

vi.mock('resend', () => ({
  Resend: class {
    batch = { send }
    emails = { send: sendOne }
  },
}))
vi.mock('@/lib/integration-config', () => ({ getEmailConfig: () => config() }))

vi.mock('@/lib/subscribers', () => ({ listSubscribers: () => subscribers() }))

import { UNSUBSCRIBE } from '@/lib/digest'
import { sendDigestEmail, sendPaper, sendTestEmail } from '@/lib/email'

const newsletter = { subject: 'News', html: `<body>Hello %%FIRST_NAME%%! Public ${UNSUBSCRIBE}</body>`, replyTo: 'hi@acme.example', fromName: 'Acme "Inc" <x>' }
const digest = {
  signals: { subject: 'Signals', html: `<body>Private ${UNSUBSCRIBE}</body>` },
  origin: 'https://distill.example',
}
const ready = { apiKey: 're_test', from: 'Acme <signals@acme.example>' }
const people = [
  { id: 'id-a', email: 'a@acme.example', edition: 'signals', active: true },
  { id: 'id-b', email: 'b@acme.example', edition: 'both', active: true },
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
    expect(first.html).toContain('https://distill.example/unsubscribe?id=id-a&edition=signals')
    expect(first.html).not.toContain('id-b')
    expect(second.headers['List-Unsubscribe']).toBe('<https://distill.example/api/unsubscribe?id=id-b&edition=signals>')
  })

  it('sends Signals only to people who have it on, and never the newsletter', async () => {
    subscribers.mockResolvedValue([
      ...people,
      { id: 'id-c', email: 'c@acme.example', edition: 'signals', active: false },
    ])
    send.mockResolvedValueOnce({ data: { data: [] }, error: null })
    await sendDigestEmail(digest)
    expect(send.mock.calls[0][0].map((m: { to: string; subject: string }) => [m.to, m.subject])).toEqual([
      ['a@acme.example', 'Signals'],
      ['b@acme.example', 'Signals'],
    ])
  })

  it('reports one refused address and still counts the rest', async () => {
    send.mockResolvedValueOnce({ data: { data: [{ id: '1' }], errors: [{ index: 1, message: 'bad address' }] }, error: null })
    expect(await sendDigestEmail(digest)).toEqual({ sent: true, recipients: ['a@acme.example'], error: 'b@acme.example: bad address' })
  })

  it('splits long lists into batches of 100', async () => {
    subscribers.mockResolvedValue(Array.from({ length: 150 }, (_, n) => ({ id: `${n}`, email: `p${n}@acme.example`, edition: 'signals', active: true })))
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
    const result = await sendTestEmail([newsletter, digest.signals], ['me@acme.example'], 'https://distill.example')
    expect(result).toEqual({ sent: true, recipients: ['me@acme.example', 'me@acme.example'] })
    expect(subscribers).not.toHaveBeenCalled()
    const sent = send.mock.calls[0][0]
    expect(sent.map((m: { subject: string }) => m.subject)).toEqual(['[Test] News', '[Test] Signals'])
    expect(sent[0]).toMatchObject({ from: '"Acme Inc x" <signals@acme.example>', replyTo: 'hi@acme.example' })
    expect(sent[0].html).not.toContain(UNSUBSCRIBE)
    expect(sent[0].html).toContain('Hello there! Public')
  })
})

describe('sendPaper', () => {
  const paper = { subject: 'The Daily: Rates rose', html: '<img src="cid:picture-1">', pictures: [{ id: 'picture-1', png: Buffer.from('dots') }] }
  const sent = { data: { id: '1' }, error: null }

  it('puts the pictures inside it and schedules it, once a day for each reader', async () => {
    sendOne.mockResolvedValue(sent)
    const at = new Date(Date.now() + 3_600_000)
    expect(await sendPaper(paper, 'The Daily', ['a@acme.example', 'b@acme.example'], { at, once: '2026-12-31' })).toEqual({ sent: true, recipients: ['a@acme.example', 'b@acme.example'] })
    const [email, extra] = sendOne.mock.calls[0]
    expect(email).toEqual({ from: '"The Daily" <signals@acme.example>', to: 'a@acme.example', subject: paper.subject, html: paper.html, scheduledAt: at.toISOString(), attachments: [{ filename: 'picture-1.png', content: paper.pictures[0].png, contentType: 'image/png', contentId: 'picture-1' }] })
    expect([extra, sendOne.mock.calls[1][1]]).toEqual([{ idempotencyKey: 'daily-paper/2026-12-31/a@acme.example' }, { idempotencyKey: 'daily-paper/2026-12-31/b@acme.example' }])
  })

  it('sends at once when the hour has passed, and marks a test', async () => {
    sendOne.mockResolvedValue(sent)
    await sendPaper(paper, 'The Daily', ['a@acme.example'], { at: new Date(Date.now() - 1000), once: '2026-12-31' })
    await sendPaper(paper, 'The Daily', ['a@acme.example'])
    expect(sendOne.mock.calls[0][0]).not.toHaveProperty('scheduledAt')
    expect(sendOne.mock.calls[1]).toEqual([expect.objectContaining({ subject: `[Test] ${paper.subject}` }), undefined])
  })

  it('goes on when one address fails, and counts one that has it already', async () => {
    sendOne.mockResolvedValueOnce({ data: null, error: { name: 'validation_error', message: 'Bad address' } }).mockResolvedValueOnce({ data: null, error: { name: 'invalid_idempotent_request', message: 'Same key' } })
    expect(await sendPaper(paper, 'The Daily', ['a@acme.example', 'b@acme.example'], { once: '2026-12-31' })).toEqual({ sent: true, recipients: ['b@acme.example'], error: 'a@acme.example: Bad address' })
  })
})
