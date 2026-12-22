import crypto from 'crypto'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const { known, inserted, conflicts } = vi.hoisted(() => ({
  known: [] as { notes: string }[], inserted: [] as Record<string, unknown>[], conflicts: { n: 0 },
}))
vi.mock('@/lib/integration-config', () => ({ getLinearConfig: async () => ({ apiKey: 'k' }) }))
vi.mock('@/lib/account-impact', () => ({ resolveAccountLink: async () => ({ accountId: 'acct' }) }))
vi.mock('@/lib/source-doctor/checks', () => ({ LINEAR_SOURCES: ['linear'] }))
vi.mock('@/lib/structure-later', () => ({ structureNow: vi.fn() }))
vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({ from: () => ({ where: async () => known }) }),
    insert: () => ({
      values: (rows: Record<string, unknown>[]) => {
        inserted.push(...rows)
        return { onConflictDoNothing: () => ({ returning: async () => rows.slice(conflicts.n).map((_, id) => ({ id })) }) }
      },
    }),
  },
}))

import { LINEAR_KINDS, buildQuery, importLinearPage } from '@/lib/linear-import'
import { formatIssue } from '@/lib/linear-format'

const fetchMock = vi.fn()
const since = new Date('2026-07-04')
const page = (kind: string, nodes: unknown[], endCursor: string | null = null) => ({
  status: 200,
  json: async () => ({ data: { [kind]: { nodes, pageInfo: { hasNextPage: endCursor !== null, endCursor } } } }),
})
const issue = (n: number, extra = {}) => ({
  createdAt: '2026-08-01T10:00:00.000Z', url: `https://linear.app/i/${n}`, identifier: `P-${n}`, title: `t${n}`, creator: { id: 'u' }, ...extra,
})

beforeEach(() => {
  known.length = 0
  inserted.length = 0
  conflicts.n = 0
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => vi.unstubAllGlobals())

describe('importLinearPage', () => {
  it('keeps the original date and hashes like the webhook does', async () => {
    fetchMock.mockResolvedValue(page('issues', [issue(1)], 'c1'))
    const r = await importLinearPage('issues', since, null)
    expect(r).toEqual({ imported: 1, skipped: 0, next: { kind: 'issues', cursor: 'c1' } })
    expect(inserted[0]).toMatchObject({
      createdAt: new Date('2026-08-01T10:00:00.000Z'),
      status: 'unprocessed',
      contentHash: crypto.createHash('sha256').update(formatIssue(issue(1))).digest('hex'),
    })
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).variables).toEqual({ filter: { createdAt: { gte: since.toISOString() } }, after: null })
  })

  it('skips items already imported, deleted ones and duplicates', async () => {
    known.push({ notes: 'Linear: https://linear.app/i/1' })
    conflicts.n = 1
    fetchMock.mockResolvedValue(page('issues', [issue(1), issue(2, { trashed: true }), issue(3), issue(4)]))
    expect(await importLinearPage('issues', since, null)).toMatchObject({ imported: 1, skipped: 3 })
    expect(inserted.map((r) => r.notes)).toEqual(['Linear: https://linear.app/i/3', 'Linear: https://linear.app/i/4'])
  })

  it('goes through every kind of item, then stops', async () => {
    const seen = []
    let next: { kind: (typeof LINEAR_KINDS)[number]; cursor: string | null } | null = { kind: LINEAR_KINDS[0], cursor: null }
    while (next) {
      seen.push(next.kind)
      fetchMock.mockResolvedValueOnce(page(next.kind, []))
      next = (await importLinearPage(next.kind, since, next.cursor)).next
    }
    expect(seen).toEqual(LINEAR_KINDS)
  })

  it('links a customer request to its account', async () => {
    fetchMock.mockResolvedValue(page('customerNeeds', [{ createdAt: '2026-08-01T10:00:00Z', body: 'please', customer: { name: 'Acme' } }]))
    await importLinearPage('customerNeeds', since, null)
    expect(inserted[0]).toMatchObject({ contributor: 'Acme', accountId: 'acct', isFeedback: true })
  })

  it.each([
    [401, 'AUTHENTICATION_ERROR', /rejected the API key/],
    [400, 'RATELIMITED', /limiting requests/],
    [500, 'X', /Try again/],
  ])('explains a %s from Linear', async (status, code, text) => {
    fetchMock.mockResolvedValue({ status, json: async () => ({ errors: [{ message: 'no', extensions: { code } }] }) })
    await expect(importLinearPage('issues', since, null)).rejects.toThrow(text)
  })

  it('moves on when the Linear plan does not include a kind of item', async () => {
    fetchMock.mockResolvedValue({
      status: 200,
      json: async () => ({ data: null, errors: [{ message: 'Customer requests are not available in this workspace.', extensions: { code: 'FORBIDDEN' } }] }),
    })
    expect(await importLinearPage('customerNeeds', since, null)).toEqual({
      imported: 0,
      skipped: 0,
      next: { kind: 'projectUpdates', cursor: null },
    })
  })

  it('asks for archived items too', () => {
    for (const kind of LINEAR_KINDS) expect(buildQuery(kind)).toContain('includeArchived: true')
  })
})
