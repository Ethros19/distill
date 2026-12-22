import { describe, it, expect, vi, beforeEach } from 'vitest'

const { send, config } = vi.hoisted(() => ({ send: vi.fn(), config: vi.fn() }))

vi.mock('resend', () => ({
  Resend: class {
    emails = { send }
  },
}))
vi.mock('@/lib/integration-config', () => ({ getEmailConfig: () => config() }))

import { sendDigestEmail } from '@/lib/email'

const digest = {
  html: '<h1>Digest</h1>',
  periodStart: new Date('2026-03-17T09:00:00Z'),
  periodEnd: new Date('2026-03-24T09:00:00Z'),
  signalCount: 3,
}
const ready = { apiKey: 're_test', from: 'Acme <signals@acme.example>', recipients: ['a@acme.example', 'b@acme.example'] }

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  config.mockResolvedValue(ready)
})

describe('sendDigestEmail', () => {
  it('sends to the configured recipients from the configured sender', async () => {
    send.mockResolvedValueOnce({ data: { id: '1' }, error: null })
    expect(await sendDigestEmail(digest)).toEqual({ sent: true, recipients: ready.recipients })
    const args = send.mock.calls[0][0]
    expect(args).toMatchObject({ from: ready.from, to: ready.recipients, html: digest.html })
    expect(args.subject).toContain('3 signals')
    expect(args.subject).toContain('Mar 17')
  })

  it('does nothing without recipients', async () => {
    config.mockResolvedValue({ ...ready, recipients: [] })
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
