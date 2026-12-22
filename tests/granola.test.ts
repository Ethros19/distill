import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/db', () => ({ db: {} }))
vi.mock('@/lib/structurer', () => ({ structureInput: vi.fn() }))
vi.mock('@/lib/llm/provider-factory', () => ({ getLLMProviderAsync: vi.fn() }))
vi.mock('@/lib/account-impact', () => ({ resolveAccountLink: vi.fn() }))

import {
  buildCallContent,
  pickContributor,
  granolaContentHash,
  type GranolaNote,
} from '@/lib/granola'

function note(overrides: Partial<GranolaNote> = {}): GranolaNote {
  return {
    id: 'not_1d3tmYTlCICgjy',
    title: 'Acme onboarding call',
    owner: { name: 'Ethan', email: 'ethan@withpiper.ai' },
    created_at: '2026-12-20T15:00:00Z',
    updated_at: '2026-12-20T16:00:00Z',
    deleted_at: null,
    web_url: 'https://notes.granola.ai/d/abc',
    summary_text: 'plain summary',
    summary_markdown: '## Pain points\n- Budget export is slow',
    private_notes_markdown: null,
    private_notes_text: null,
    attendees: [
      { name: 'Ethan', email: 'ethan@withpiper.ai' },
      { name: 'Jo Smith', email: 'jo@acme.com' },
    ],
    calendar_event: {
      event_title: 'Acme x Piper',
      invitees: [{ email: 'jo@acme.com' }],
      scheduled_start_time: '2026-12-19T17:00:00Z',
    },
    ...overrides,
  }
}

describe('pickContributor', () => {
  it('picks the first attendee outside the owner domain', () => {
    expect(pickContributor(note())).toBe('jo@acme.com')
  })

  it('falls back to invitees when attendees are all internal', () => {
    expect(
      pickContributor(note({ attendees: [{ name: null, email: 'ethan@withpiper.ai' }] })),
    ).toBe('jo@acme.com')
  })

  it('uses the channel placeholder for internal calls', () => {
    expect(
      pickContributor(
        note({
          attendees: [{ name: null, email: 'taylor@withpiper.ai' }],
          calendar_event: null,
        }),
      ),
    ).toBe('granola')
  })
})

describe('buildCallContent', () => {
  it('includes title, scheduled date, attendees, link and markdown summary', () => {
    const content = buildCallContent(note())
    expect(content).toContain('Call notes: Acme onboarding call')
    expect(content).toContain('Date: 2026-12-19')
    expect(content).toContain('Jo Smith <jo@acme.com>')
    expect(content).toContain('Granola: https://notes.granola.ai/d/abc')
    expect(content).toContain('Budget export is slow')
    expect(content).not.toContain('plain summary')
  })

  it('appends private notes and falls back to summary_text', () => {
    const content = buildCallContent(
      note({ summary_markdown: null, private_notes_markdown: 'They might churn' }),
    )
    expect(content).toContain('plain summary')
    expect(content).toContain('My notes:\nThey might churn')
  })

  it('caps content at 10,000 characters', () => {
    const content = buildCallContent(note({ summary_markdown: 'x'.repeat(20_000) }))
    expect(content.length).toBeLessThanOrEqual(10_000)
    expect(content.endsWith('[truncated]')).toBe(true)
  })
})

describe('granolaContentHash', () => {
  it('is stable and case-insensitive on note ID', () => {
    expect(granolaContentHash('not_ABC')).toBe(granolaContentHash('NOT_abc'))
    expect(granolaContentHash('not_a')).not.toBe(granolaContentHash('not_b'))
  })
})
