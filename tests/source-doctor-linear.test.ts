import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const { config, lastInput } = vi.hoisted(() => ({ config: vi.fn(), lastInput: vi.fn() }))
vi.mock('@/lib/integration-config', () => ({ getLinearConfig: () => config(), getEmailConfig: vi.fn() }))
vi.mock('@/lib/granola', () => ({}))
vi.mock('@/lib/secrets', () => ({ SECRET_SETTING_KEYS: [] }))
vi.mock('@/lib/db', () => ({ db: { select: () => ({ from: () => ({ where: async () => [{ last: lastInput() }] }) }) } }))

import { checkLinear } from '@/lib/source-doctor/checks'
import { ConnectionCard } from '@/app/dashboard/components/connection-card'
import { openProblem } from '@/lib/source-doctor/types'

const DAY = 24 * 60 * 60 * 1000
const fetchMock = vi.fn()
const json = (body: unknown, status = 200) => ({ status, json: async () => body })
const goodKey = json({ data: { viewer: { id: 'u' }, team: { name: 'Piper' } } })
const hooks = (nodes: unknown[]) => json({ data: { webhooks: { nodes } } })
const ids = async () => (await checkLinear()).map((f) => f.id)

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  config.mockResolvedValue({ apiKey: 'k', teamId: 't', webhookSecret: 's', configured: true, intakeEnabled: true })
  lastInput.mockReturnValue(new Date())
})
afterEach(() => vi.unstubAllGlobals())

describe('checkLinear', () => {
  it('finds nothing wrong with a good key and a live webhook', async () => {
    fetchMock.mockResolvedValueOnce(goodKey).mockResolvedValueOnce(hooks([{ url: 'https://a.example/api/webhooks/linear', enabled: true }]))
    expect(await ids()).toEqual([])
  })

  it('reports a rejected key and, separately, that imports have stopped', async () => {
    fetchMock.mockResolvedValueOnce(json({ errors: [{ message: 'Authentication required' }] }, 401))
    lastInput.mockReturnValue(new Date(Date.now() - 171 * DAY))
    const findings = await checkLinear()
    expect(findings.map((f) => f.id)).toEqual(['linear:key-rejected', 'linear:quiet'])
    expect(findings[1].title).toContain('171 days')
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('says when Linear switched the webhook off', async () => {
    fetchMock.mockResolvedValueOnce(goodKey).mockResolvedValueOnce(hooks([{ url: 'https://a.example/api/webhooks/linear', enabled: false }]))
    expect(await ids()).toEqual(['linear:webhook-disabled'])
  })

  it('says when no webhook points at Distill', async () => {
    fetchMock.mockResolvedValueOnce(goodKey).mockResolvedValueOnce(hooks([{ url: null, enabled: true }, { url: 'https://other.example', enabled: true }]))
    expect(await ids()).toEqual(['linear:no-webhook'])
  })

  it('falls back to how quiet it is when the key cannot read webhooks', async () => {
    fetchMock.mockResolvedValueOnce(goodKey).mockResolvedValueOnce(json({ data: null, errors: [{ message: 'admin only' }] }))
    lastInput.mockReturnValue(new Date(Date.now() - 20 * DAY))
    expect(await ids()).toEqual(['linear:quiet'])
  })

  it('ignores deliveries when importing is off', async () => {
    config.mockResolvedValue({ apiKey: 'k', teamId: 't', webhookSecret: 's', configured: true, intakeEnabled: false })
    fetchMock.mockResolvedValueOnce(goodKey)
    lastInput.mockReturnValue(new Date(0))
    expect(await ids()).toEqual([])
  })
})

describe('openProblem', () => {
  const f = (id: string, severity: 'ok' | 'warning' | 'error', sourceType: 'work' | 'email' = 'work') => ({ id, severity, sourceType, sourceName: 'x', title: id })
  const report = (...findings: ReturnType<typeof f>[]) => ({ ranAt: '', trigger: 'manual' as const, findings })
  it('picks the worst open problem for that source only', () => {
    expect(openProblem(report(f('w', 'warning'), f('e', 'error'), f('m', 'error', 'email')), 'work')?.id).toBe('e')
    expect(openProblem(report(f('fixed', 'ok'), f('m', 'error', 'email')), 'work')).toBeNull()
    expect(openProblem(null, 'work')).toBeNull()
  })
})

describe('ConnectionCard', () => {
  const card = (problem: { title: string } | null) =>
    renderToStaticMarkup(createElement(ConnectionCard, { name: 'Linear', description: 'd', status: 'connected', problem }))
  it('never says Connected while the doctor reports a problem', () => {
    const html = card({ title: 'Linear rejected the API key' })
    expect(html).toContain('Needs attention')
    expect(html).toContain('Linear rejected the API key')
    expect(html).not.toContain('Connected')
    expect(card(null)).toContain('Connected')
  })
})
