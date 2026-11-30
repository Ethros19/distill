import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const mockSelectResult = vi.fn()
const mockInsertValues = vi.fn()
const mockUpdateSet = vi.fn()
const mockFindConflict = vi.fn()
const mockSync = vi.fn()
const mockBatch = vi.fn()

/** A chainable query stub that resolves to the next mockSelectResult value. */
function selectChain() {
  const chain: Record<string, unknown> = {}
  for (const method of ['from', 'where', 'orderBy', 'groupBy', 'limit']) {
    chain[method] = () => chain
  }
  chain.then = (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
    Promise.resolve(mockSelectResult()).then(resolve, reject)
  return chain
}

vi.mock('@/lib/db', () => ({
  db: {
    select: () => selectChain(),
    insert: () => ({
      values: (values: Record<string, unknown>) => {
        mockInsertValues(values)
        return {
          returning: async () => [{ id: `new-${String(values.name)}`, domains: [], ...values }],
        }
      },
    }),
    update: () => ({
      set: (set: Record<string, unknown>) => ({
        where: async () => {
          mockUpdateSet(set)
        },
      }),
    }),
    batch: async (items: unknown[]) => {
      mockBatch(items.length)
      return Promise.all(items)
    },
  },
}))

vi.mock('@/lib/account-impact', () => ({
  findAccountConflict: (...args: unknown[]) => mockFindConflict(...args),
  syncAccountWeighting: () => mockSync(),
}))

// ---------------------------------------------------------------------------
// Import after mocks
// ---------------------------------------------------------------------------

import { POST as createAccount } from '@/app/api/accounts/route'
import { POST as importAccounts } from '@/app/api/accounts/import/route'

function jsonRequest(url: string, body: unknown) {
  return new NextRequest(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  mockFindConflict.mockResolvedValue(null)
  mockSync.mockResolvedValue({ relinked: 3, signalsUpdated: 2 })
})

// ---------------------------------------------------------------------------
// POST /api/accounts
// ---------------------------------------------------------------------------

describe('POST /api/accounts', () => {
  const url = 'http://localhost/api/accounts'

  it('rejects invalid JSON', async () => {
    const res = await createAccount(jsonRequest(url, '{nope'))
    expect(res.status).toBe(400)
  })

  it('requires a name', async () => {
    const res = await createAccount(jsonRequest(url, { domains: ['acme.com'] }))
    expect(res.status).toBe(422)
    expect((await res.json()).error).toBe('name is required')
    expect(mockInsertValues).not.toHaveBeenCalled()
  })

  it('refuses shared email providers as account domains', async () => {
    const res = await createAccount(jsonRequest(url, { name: 'Acme', domains: 'gmail.com' }))
    expect(res.status).toBe(422)
    expect(mockInsertValues).not.toHaveBeenCalled()
  })

  it('returns 409 when the name or a domain is already taken', async () => {
    mockFindConflict.mockResolvedValueOnce('acme.com already belongs to Acme Corp')
    const res = await createAccount(jsonRequest(url, { name: 'Acme 2', domains: 'acme.com' }))
    expect(res.status).toBe(409)
    expect((await res.json()).error).toMatch(/already belongs/)
    expect(mockInsertValues).not.toHaveBeenCalled()
  })

  it('creates the account, then relinks inputs and re-weights signals', async () => {
    mockSelectResult.mockReturnValueOnce([{ inputCount: 7 }])
    const res = await createAccount(
      jsonRequest(url, { name: 'Acme Corp', domains: 'https://acme.com, acme.io', arr: '$120k', tier: 'Enterprise' }),
    )
    expect(res.status).toBe(201)
    expect(mockInsertValues).toHaveBeenCalledWith({
      name: 'Acme Corp',
      domains: ['acme.com', 'acme.io'],
      arr: 120_000,
      tier: 'Enterprise',
      notes: null,
    })
    expect(mockFindConflict).toHaveBeenCalledWith('Acme Corp', ['acme.com', 'acme.io'])
    expect(mockSync).toHaveBeenCalledOnce()
    const data = await res.json()
    expect(data.account).toMatchObject({ name: 'Acme Corp', inputCount: 7 })
    expect(data).toMatchObject({ relinked: 3, signalsUpdated: 2 })
  })
})

// ---------------------------------------------------------------------------
// POST /api/accounts/import
// ---------------------------------------------------------------------------

describe('POST /api/accounts/import', () => {
  const url = 'http://localhost/api/accounts/import'

  it('requires CSV text', async () => {
    const res = await importAccounts(jsonRequest(url, { csv: '  ' }))
    expect(res.status).toBe(422)
  })

  it('explains a missing name column', async () => {
    const res = await importAccounts(jsonRequest(url, { csv: 'domain\nacme.com' }))
    expect(res.status).toBe(422)
    expect((await res.json()).error).toMatch(/No name column/)
  })

  it('creates new accounts, merges existing ones, and skips domains owned elsewhere', async () => {
    // Existing accounts in the database
    mockSelectResult.mockReturnValueOnce([
      { id: 'acme-id', name: 'Acme Corp', domains: ['acme.com'] },
      { id: 'globex-id', name: 'Globex', domains: ['globex.com'] },
    ])
    const csv = [
      'name,domains,arr,tier',
      'acme corp,acme.io,150k,', // existing (case-insensitive): merge domain, update ARR, keep tier
      'Initech,"initech.com; globex.com",20000,Startup', // globex.com belongs to Globex
    ].join('\n')

    const res = await importAccounts(jsonRequest(url, { csv }))
    expect(res.status).toBe(200)
    const data = await res.json()

    expect(data).toMatchObject({ created: 1, updated: 1, relinked: 3, signalsUpdated: 2, errors: [] })
    expect(data.warnings).toEqual([{ name: 'Initech', message: 'globex.com already belongs to another account, skipped' }])

    expect(mockUpdateSet).toHaveBeenCalledOnce()
    const set = mockUpdateSet.mock.calls[0][0]
    expect(set).toMatchObject({ domains: ['acme.com', 'acme.io'], arr: 150_000 })
    expect(set).not.toHaveProperty('tier')

    expect(mockInsertValues).toHaveBeenCalledWith([
      {
        name: 'Initech',
        domains: ['initech.com'],
        arr: 20_000,
        tier: 'Startup',
      },
    ])
    // One multi-row insert and one update, sent together
    expect(mockBatch).toHaveBeenCalledExactlyOnceWith(2)
    expect(mockSync).toHaveBeenCalledOnce()
  })

  it('writes a large import in a few batched requests, not one per row', async () => {
    mockSelectResult.mockReturnValueOnce([])
    const csv = ['name,domain', ...Array.from({ length: 1200 }, (_, i) => `Company ${i},company${i}.com`)].join('\n')

    const res = await importAccounts(jsonRequest(url, { csv }))
    expect(res.status).toBe(200)
    expect((await res.json()).created).toBe(1200)
    // 1,200 new accounts → three multi-row inserts in a single batch
    expect(mockInsertValues).toHaveBeenCalledTimes(3)
    expect(mockBatch).toHaveBeenCalledExactlyOnceWith(3)
  })

  it('caps an account at 20 domains when merging', async () => {
    const existingDomains = Array.from({ length: 19 }, (_, i) => `acme${i}.com`)
    mockSelectResult.mockReturnValueOnce([{ id: 'acme-id', name: 'Acme', domains: existingDomains }])
    const csv = 'name,domains\nAcme,"acme-a.com, acme-b.com"'

    const data = await (await importAccounts(jsonRequest(url, { csv }))).json()
    expect(mockUpdateSet.mock.calls[0][0].domains).toHaveLength(20)
    expect(data.warnings).toEqual([
      { name: 'Acme', message: 'An account can have at most 20 domains; skipped acme-b.com' },
    ])
  })
})
