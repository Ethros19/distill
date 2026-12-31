import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getPerson, insert } = vi.hoisted(() => ({ getPerson: vi.fn(), insert: vi.fn() }))
vi.mock('@/lib/people', () => ({ getPerson }))
vi.mock('@/lib/db', () => ({ db: { insert: () => ({ values: (row: object) => ({ onConflictDoUpdate: async () => insert(row) }) }) } }))

import { lastEdit, markEdit } from '@/lib/last-edit'

const T = (n: number) => `2026-12-${n}T09:00:00.000Z`
const issue = (savedAt: string, by: 'distill' | 'person' = 'distill') => ({ by, writtenAt: T(20), savedAt })
const ana = { at: T(22), by: { id: 'u1', name: 'Ana' } }

describe('who changed an issue last', () => {
  it('is Distill for one nobody has touched', () => {
    expect(lastEdit(undefined, { writtenAt: T(20) })).toEqual({ at: T(20), by: 'distill' })
    expect(lastEdit(undefined, { issue: issue(T(20)), writtenAt: T(19) })).toEqual({ at: T(20), by: 'distill' })
  })

  it('is the person who saved it, without their id', () => {
    expect(lastEdit(ana, { issue: issue(T(21)), writtenAt: T(20) })).toEqual({ at: T(22), by: { name: 'Ana' } })
  })

  it('is Distill again once it has written the issue again', () => {
    expect(lastEdit({ at: T(24) }, { issue: issue(T(23)), writtenAt: T(20) })).toEqual({ at: T(24), by: 'distill' })
    expect(lastEdit(ana, { writtenAt: T(25) })).toEqual({ at: T(25), by: 'distill' })
  })

  it("names nobody when it isn't known who changed it", () => {
    expect(lastEdit(undefined, { issue: issue(T(21)), writtenAt: T(20) })).toEqual({ at: T(21), by: null })
    expect(lastEdit(undefined, { issue: issue(T(20), 'person'), writtenAt: T(20) })).toEqual({ at: T(20), by: null })
    expect(lastEdit(ana, { issue: issue(T(21)), writtenAt: T(20), correctedAt: T(26) })).toEqual({ at: T(26), by: null })
  })
})

describe('keeping it', () => {
  beforeEach(() => void (insert.mockReset(), getPerson.mockReset().mockResolvedValue({ name: '', email: 'ana@acme.example' })))

  it('says who it was, by their address when Distill has no name', async () => {
    await markEdit('r1', 'u1')
    expect(insert.mock.calls[0][0].key).toBe('last_edit_r1')
    expect(JSON.parse(insert.mock.calls[0][0].value)).toMatchObject({ by: { id: 'u1', name: 'ana@acme.example' } })
    await markEdit('r1', null)
    expect(JSON.parse(insert.mock.calls[1][0].value)).not.toHaveProperty('by')
  })

  it("doesn't make a change that was saved look like it failed", async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    insert.mockRejectedValue(new Error('down'))
    await expect(markEdit('r1', null)).resolves.toBeUndefined()
  })
})
