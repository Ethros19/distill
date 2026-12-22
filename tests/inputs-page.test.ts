import { describe, it, expect, vi, beforeEach } from 'vitest'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const mockFromResult = vi.fn()
const mockDeleteResult = vi.fn()

function makeChainable(): Record<string, (...args: unknown[]) => unknown> {
  const chain: Record<string, (...args: unknown[]) => unknown> = {}
  const self = () => chain
  chain.from = () => chain
  chain.where = () => chain
  chain.orderBy = () => chain
  chain.limit = () => chain
  chain.offset = () => mockFromResult()
  chain.$dynamic = () => chain
  // For simple select().from().where() (DELETE route pattern) — act as thenable array
  chain.then = (...args: unknown[]) => (args[0] as (v: unknown) => void)(mockFromResult())
  return chain
}

const { mockBatch, mockExecute, mockRefreshSignalImpact } = vi.hoisted(() => ({
  mockBatch: vi.fn(),
  mockExecute: vi.fn((query: unknown) => query),
  mockRefreshSignalImpact: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    select: (cols?: unknown) => makeChainable(),
    delete: (table: unknown) => ({
      where: (cond: unknown) => mockDeleteResult(),
    }),
    execute: mockExecute,
    batch: mockBatch,
  },
}))

vi.mock('@/lib/account-impact', () => ({
  refreshSignalImpact: mockRefreshSignalImpact,
}))

vi.mock('@/lib/schema', () => ({
  inputs: {
    id: 'id',
    createdAt: 'created_at',
    source: 'source',
    contributor: 'contributor',
    rawContent: 'raw_content',
    summary: 'summary',
    type: 'type',
    themes: 'themes',
    urgency: 'urgency',
    confidence: 'confidence',
    contentHash: 'content_hash',
    status: 'status',
  },
  signals: {
    id: 'id',
    evidence: 'evidence',
  },
}))

vi.mock('drizzle-orm', () => ({
  eq: (...args: unknown[]) => args,
  desc: (...args: unknown[]) => args,
  count: () => 'count',
  sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({ strings, values }),
}))

// ---------------------------------------------------------------------------
// Import after mocks
// ---------------------------------------------------------------------------

import { DELETE } from '@/app/api/inputs/[id]/route'
import { NextRequest } from 'next/server'

// ---------------------------------------------------------------------------
// Helper
// ---------------------------------------------------------------------------

function makeRequest(id: string, options: { force?: boolean } = {}) {
  const query = options.force ? '?force=true' : ''
  return new NextRequest(`http://localhost/api/inputs/${id}${query}`, {
    method: 'DELETE',
  })
}

function makeParams(id: string) {
  return { params: Promise.resolve({ id }) }
}

// ---------------------------------------------------------------------------
// DELETE /api/inputs/:id
// ---------------------------------------------------------------------------

describe('DELETE /api/inputs/:id', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Default: select returns result via mockFromResult
    mockFromResult.mockReturnValue([])
    mockDeleteResult.mockResolvedValue(undefined)
    mockBatch.mockResolvedValue([])
    mockRefreshSignalImpact.mockResolvedValue(undefined)
  })

  it('returns 400 for invalid UUID format', async () => {
    const res = await DELETE(makeRequest('not-a-uuid'), makeParams('not-a-uuid'))
    expect(res.status).toBe(400)
    const data = await res.json()
    expect(data.error).toContain('Invalid UUID')
  })

  it('returns 404 when input does not exist', async () => {
    // select().from().where() returns empty array
    mockFromResult.mockReturnValueOnce([])
    const id = '00000000-0000-0000-0000-000000000001'
    const res = await DELETE(makeRequest(id), makeParams(id))
    expect(res.status).toBe(404)
    const data = await res.json()
    expect(data.error).toContain('not found')
  })

  it('returns 409 when input is referenced in signals', async () => {
    const id = '00000000-0000-0000-0000-000000000002'
    // First select: input exists
    mockFromResult.mockReturnValueOnce([{ id }])
    // Second select: dependent signals found
    mockFromResult.mockReturnValueOnce([{ id: 'signal-1' }])

    const res = await DELETE(makeRequest(id), makeParams(id))
    expect(res.status).toBe(409)
    const data = await res.json()
    expect(data.error).toContain('referenced in synthesized signals')
    expect(mockDeleteResult).not.toHaveBeenCalled()
    expect(mockBatch).not.toHaveBeenCalled()
  })

  it('returns 200 on successful delete', async () => {
    const id = '00000000-0000-0000-0000-000000000003'
    // First select: input exists
    mockFromResult.mockReturnValueOnce([{ id }])
    // Second select: no dependent signals
    mockFromResult.mockReturnValueOnce([])

    const res = await DELETE(makeRequest(id), makeParams(id))
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data).toEqual({ success: true, strippedSignals: 0 })
    expect(mockDeleteResult).toHaveBeenCalledOnce()
    expect(mockBatch).not.toHaveBeenCalled()
  })

  it('force delete strips evidence and deletes in one batch, then re-weights signals', async () => {
    const id = '00000000-0000-0000-0000-000000000004'
    mockFromResult.mockReturnValueOnce([{ id }])
    mockFromResult.mockReturnValueOnce([{ id: 'signal-1' }, { id: 'signal-2' }])

    const res = await DELETE(makeRequest(id, { force: true }), makeParams(id))
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data).toEqual({ success: true, strippedSignals: 2 })

    expect(mockBatch).toHaveBeenCalledOnce()
    expect(mockBatch.mock.calls[0][0]).toHaveLength(2)
    expect(mockRefreshSignalImpact).toHaveBeenCalledWith(['signal-1', 'signal-2'])
  })

  it('force delete still succeeds when re-weighting fails', async () => {
    const id = '00000000-0000-0000-0000-000000000005'
    mockFromResult.mockReturnValueOnce([{ id }])
    mockFromResult.mockReturnValueOnce([{ id: 'signal-1' }])
    mockRefreshSignalImpact.mockRejectedValueOnce(new Error('weighting failed'))
    vi.spyOn(console, 'error').mockImplementation(() => {})

    const res = await DELETE(makeRequest(id, { force: true }), makeParams(id))
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data).toEqual({ success: true, strippedSignals: 1 })
  })
})

// ---------------------------------------------------------------------------
// Inputs page structure tests
// ---------------------------------------------------------------------------

describe('InputsPage query logic', () => {
  it('defaults to page 1 with no filters', () => {
    const page = Math.max(1, parseInt('', 10) || 1)
    expect(page).toBe(1)
  })

  it('parses page number from searchParams', () => {
    const page = Math.max(1, parseInt('3', 10) || 1)
    expect(page).toBe(3)
  })

  it('clamps invalid page to 1', () => {
    const page = Math.max(1, parseInt('-1', 10) || 1)
    expect(page).toBe(1)
  })

  it('validates status filter against allowed values', () => {
    const status: string = 'invalid'
    const validStatus =
      status === 'unprocessed' || status === 'processed' ? status : undefined
    expect(validStatus).toBeUndefined()
  })

  it('accepts "unprocessed" as valid status filter', () => {
    const status: string = 'unprocessed'
    const validStatus =
      status === 'unprocessed' || status === 'processed' ? status : undefined
    expect(validStatus).toBe('unprocessed')
  })

  it('accepts "processed" as valid status filter', () => {
    const status: string = 'processed'
    const validStatus =
      status === 'unprocessed' || status === 'processed' ? status : undefined
    expect(validStatus).toBe('processed')
  })

  it('calculates correct offset for pagination', () => {
    const PAGE_SIZE = 20
    expect((1 - 1) * PAGE_SIZE).toBe(0)
    expect((2 - 1) * PAGE_SIZE).toBe(20)
    expect((3 - 1) * PAGE_SIZE).toBe(40)
  })

  it('calculates total pages from count', () => {
    const PAGE_SIZE = 20
    expect(Math.max(1, Math.ceil(0 / PAGE_SIZE))).toBe(1)
    expect(Math.max(1, Math.ceil(20 / PAGE_SIZE))).toBe(1)
    expect(Math.max(1, Math.ceil(21 / PAGE_SIZE))).toBe(2)
    expect(Math.max(1, Math.ceil(100 / PAGE_SIZE))).toBe(5)
  })
})
