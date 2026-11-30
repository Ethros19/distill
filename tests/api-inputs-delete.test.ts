import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const mockSelectWhere = vi.fn()
const mockDeleteWhere = vi.fn()
const mockExecute = vi.fn()
const mockBatch = vi.fn()
const mockRefreshSignalImpact = vi.fn()

vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        where: mockSelectWhere,
      }),
    }),
    delete: () => ({
      where: (...args: unknown[]) => {
        mockDeleteWhere(...args)
        return { kind: 'delete' }
      },
    }),
    execute: (...args: unknown[]) => {
      mockExecute(...args)
      return { kind: 'execute' }
    },
    batch: async (items: unknown[]) => {
      mockBatch(items)
      return items.map(() => [])
    },
  },
}))

vi.mock('@/lib/account-impact', () => ({
  refreshSignalImpact: (...args: unknown[]) => mockRefreshSignalImpact(...args),
  signalIdsForInput: vi.fn(),
  resolveAccountLink: vi.fn(),
}))

vi.mock('@/lib/schema', () => ({
  inputs: { id: 'id' },
  signals: { id: 'id', evidence: 'evidence' },
  accounts: { id: 'id' },
}))

vi.mock('drizzle-orm', () => ({
  eq: (...args: unknown[]) => args,
  sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({ strings, values }),
}))

// ---------------------------------------------------------------------------
// Import after mocks
// ---------------------------------------------------------------------------

import { DELETE } from '@/app/api/inputs/[id]/route'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeRequest(id: string) {
  const request = new NextRequest(`http://localhost/api/inputs/${id}`, {
    method: 'DELETE',
  })
  const params = Promise.resolve({ id })
  return { request, params }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('DELETE /api/inputs/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 400 for invalid UUID format', async () => {
    const { request, params } = makeRequest('not-a-uuid')

    const response = await DELETE(request, { params })
    const data = await response.json()

    expect(response.status).toBe(400)
    expect(data.error).toBe('Invalid UUID format')
    expect(mockSelectWhere).not.toHaveBeenCalled()
  })

  it('returns 404 when input not found', async () => {
    const id = '00000000-0000-0000-0000-000000000001'
    const { request, params } = makeRequest(id)

    mockSelectWhere.mockResolvedValueOnce([])

    const response = await DELETE(request, { params })
    const data = await response.json()

    expect(response.status).toBe(404)
    expect(data.error).toBe('Input not found')
  })

  it('returns 409 when input is referenced in signals', async () => {
    const id = '00000000-0000-0000-0000-000000000002'
    const { request, params } = makeRequest(id)

    // Input exists, then one signal cites it
    mockSelectWhere.mockResolvedValueOnce([{ id }])
    mockSelectWhere.mockResolvedValueOnce([{ id: 'signal-1' }])

    const response = await DELETE(request, { params })
    const data = await response.json()

    expect(response.status).toBe(409)
    expect(data.error).toBe('Input is referenced in synthesized signals')
    expect(mockDeleteWhere).not.toHaveBeenCalled()
  })

  it('returns 200 on successful deletion', async () => {
    const id = '00000000-0000-0000-0000-000000000003'
    const { request, params } = makeRequest(id)

    // Input exists and no signal cites it
    mockSelectWhere.mockResolvedValueOnce([{ id }])
    mockSelectWhere.mockResolvedValueOnce([])
    mockDeleteWhere.mockResolvedValueOnce(undefined)

    const response = await DELETE(request, { params })
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(data.success).toBe(true)
    expect(mockDeleteWhere).toHaveBeenCalled()
    expect(mockBatch).not.toHaveBeenCalled()
  })

  it('with force, strips the input from evidence and deletes it in one batch, then re-weights those signals', async () => {
    const id = '00000000-0000-0000-0000-000000000004'
    const request = new NextRequest(`http://localhost/api/inputs/${id}?force=true`, { method: 'DELETE' })

    mockSelectWhere.mockResolvedValueOnce([{ id }])
    mockSelectWhere.mockResolvedValueOnce([{ id: 'signal-1' }, { id: 'signal-2' }])

    const response = await DELETE(request, { params: Promise.resolve({ id }) })
    const data = await response.json()

    expect(response.status).toBe(200)
    expect(data).toEqual({ success: true, strippedSignals: 2 })
    expect(mockBatch).toHaveBeenCalledOnce()
    expect(mockBatch.mock.calls[0][0]).toEqual([{ kind: 'execute' }, { kind: 'delete' }])
    expect(mockRefreshSignalImpact).toHaveBeenCalledWith(['signal-1', 'signal-2'])
  })

  it('with force, still succeeds when re-weighting fails after the delete', async () => {
    const id = '00000000-0000-0000-0000-000000000005'
    const request = new NextRequest(`http://localhost/api/inputs/${id}?force=true`, { method: 'DELETE' })

    mockSelectWhere.mockResolvedValueOnce([{ id }])
    mockSelectWhere.mockResolvedValueOnce([{ id: 'signal-1' }])
    mockRefreshSignalImpact.mockRejectedValueOnce(new Error('db down'))
    vi.spyOn(console, 'error').mockImplementation(() => {})

    const response = await DELETE(request, { params: Promise.resolve({ id }) })
    expect(response.status).toBe(200)
    expect(mockBatch).toHaveBeenCalledOnce()
  })
})
