import { describe, it, expect, vi, beforeEach } from 'vitest'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const { mockExecute } = vi.hoisted(() => ({ mockExecute: vi.fn() }))

vi.mock('@/lib/db', () => ({
  db: { execute: mockExecute },
}))

// Capture the SQL text so the test can check the aggregation query's shape.
vi.mock('drizzle-orm', () => ({
  sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({
    text: strings.join('?'),
    values,
  }),
}))

// ---------------------------------------------------------------------------
// Import after mocks
// ---------------------------------------------------------------------------

import { GET as getThemes } from '@/app/api/themes/route'

// ---------------------------------------------------------------------------
// GET /api/themes tests
// ---------------------------------------------------------------------------

describe('GET /api/themes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns the aggregated theme rows from the database', async () => {
    mockExecute.mockResolvedValueOnce({
      rows: [
        { name: 'ui', count: 2 },
        { name: 'performance', count: 2 },
        { name: 'auth', count: 1 },
      ],
    })

    const response = await getThemes()
    const data = await response.json()

    expect(data.themes).toEqual([
      { name: 'ui', count: 2 },
      { name: 'performance', count: 2 },
      { name: 'auth', count: 1 },
    ])
  })

  it('returns empty array when no signals exist', async () => {
    mockExecute.mockResolvedValueOnce({ rows: [] })

    const response = await getThemes()
    const data = await response.json()

    expect(data.themes).toEqual([])
  })

  it('counts each theme occurrence in SQL, skipping empty themes, most frequent first', async () => {
    mockExecute.mockResolvedValueOnce({ rows: [] })

    await getThemes()

    expect(mockExecute).toHaveBeenCalledTimes(1)
    const query = mockExecute.mock.calls[0][0] as { text: string }
    const text = query.text.replace(/\s+/g, ' ')
    expect(text).toContain('jsonb_array_elements_text(themes)')
    expect(text).toContain('count(*)::int AS count')
    expect(text).toContain('WHERE themes IS NOT NULL AND jsonb_array_length(themes) > 0')
    expect(text).toContain('ORDER BY count DESC')
  })
})
