import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const { tableResults, mockUpdateSet, mockGetSignalAccounts, mockScopeSignal, mockGetProvider } = vi.hoisted(() => ({
  /** Rows each table's select resolves to, keyed by the table's SQL name */
  tableResults: new Map<string, unknown[]>(),
  mockUpdateSet: vi.fn(),
  mockGetSignalAccounts: vi.fn(),
  mockScopeSignal: vi.fn(),
  mockGetProvider: vi.fn(),
}))

function tableName(table: unknown): string {
  const sym = Object.getOwnPropertySymbols(table as object).find((s) => s.description === 'drizzle:Name')
  return sym ? String((table as Record<symbol, unknown>)[sym]) : 'unknown'
}

vi.mock('@/lib/db', () => ({
  db: {
    select: () => {
      let name = 'unknown'
      const chain: Record<string, unknown> = {
        from: (table: unknown) => {
          name = tableName(table)
          return chain
        },
        where: () => chain,
        then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
          Promise.resolve(tableResults.get(name) ?? []).then(resolve, reject),
      }
      return chain
    },
    update: () => ({
      set: (set: Record<string, unknown>) => ({
        where: async () => {
          mockUpdateSet(set)
        },
      }),
    }),
  },
}))

vi.mock('@/lib/account-impact', () => ({
  getSignalAccounts: (...args: unknown[]) => mockGetSignalAccounts(...args),
}))

vi.mock('@/lib/llm/provider-factory', () => ({
  getLLMProviderAsync: () => mockGetProvider(),
}))

// ---------------------------------------------------------------------------
// Import after mocks
// ---------------------------------------------------------------------------

import { GET, POST } from '@/app/api/signals/[id]/agent-brief/route'
import { loadBriefContext, excerptOf } from '@/lib/agent-brief'
import { LLMError, LLMRateLimitError } from '@/lib/llm/errors'
import type { AgentSpec } from '@/lib/agent-brief-render'

const SIGNAL_ID = '11111111-1111-4111-8111-111111111111'
const IN_1 = '00000000-0000-4000-8000-000000000001'
const IN_2 = '00000000-0000-4000-8000-000000000002'
const IN_3 = '00000000-0000-4000-8000-000000000003'

const baseSignal = {
  id: SIGNAL_ID,
  synthesisId: 'syn-1',
  statement: 'No spending limits causes surprise invoices',
  reasoning: 'Customers were surprised by overage bills.',
  evidence: [IN_1, IN_2, IN_3, '00000000-0000-4000-8000-0000000000ff', 'not-a-uuid'],
  suggestedAction: 'Add a budget cap',
  themes: ['billing'],
  strength: 4,
  status: 'new',
  linearIssueId: null,
  linearIssueUrl: null,
  relatedWork: null,
  notes: null,
  accountCount: 2,
  arrTotal: 270_000,
  impactScore: 12,
  agentSpec: null as AgentSpec | null,
  agentSpecGeneratedAt: null as Date | null,
}

const inputRows = [
  { id: IN_3, type: 'feature_request', source: 'paste', stream: null, summary: 'Asks for alerts', rawContent: 'Please add alerts' },
  { id: IN_1, type: 'feature_request', source: 'email', stream: 'product', summary: 'Wants a cap', rawContent: 'We got a bill for 3x our usual spend.' },
  { id: IN_2, type: 'complaint', source: 'linear', stream: null, summary: 'Big invoice', rawContent: 'Nobody warned us about the invoice.' },
]

const storedSpec: AgentSpec = {
  title: 'Add spending caps',
  problem: 'Invoices surprise customers.',
  goal: 'Admins can cap spend.',
  acceptance_criteria: ['Admins can set a cap'],
  out_of_scope: [],
  open_questions: [],
  implementation_hints: [],
  evidence_quotes: [{ input_id: IN_1, quote: 'We got a bill for 3x our usual spend' }],
}

function request(method: 'GET' | 'POST') {
  return new NextRequest(`http://localhost/api/signals/${SIGNAL_ID}/agent-brief`, { method })
}

const params = (id = SIGNAL_ID) => ({ params: Promise.resolve({ id }) })

beforeEach(() => {
  vi.clearAllMocks()
  tableResults.clear()
  tableResults.set('signals', [baseSignal])
  tableResults.set('inputs', inputRows)
  tableResults.set('settings', [{ key: 'product_context', value: 'Billing page exists' }])
  mockGetSignalAccounts.mockResolvedValue({
    accountCount: 2,
    arrTotal: 270_000,
    impactScore: 12,
    accounts: [
      { accountId: 'a1', name: 'Acme Corp', arr: 150_000, tier: 'Enterprise', inputCount: 1 },
      { accountId: 'a2', name: 'Globex', arr: 120_000, tier: null, inputCount: 1 },
    ],
    accountNameByInput: new Map([
      [IN_1, 'Acme Corp'],
      [IN_2, 'Globex'],
    ]),
  })
  mockScopeSignal.mockResolvedValue(storedSpec)
  mockGetProvider.mockResolvedValue({ scopeSignal: mockScopeSignal })
})

// ---------------------------------------------------------------------------
// loadBriefContext
// ---------------------------------------------------------------------------

describe('loadBriefContext', () => {
  it('keeps evidence order, attributes accounts, and sends the biggest accounts to the model first', async () => {
    const ctx = await loadBriefContext(baseSignal)

    expect(ctx.evidence.map((e) => e.id)).toEqual([IN_1, IN_2, IN_3])
    expect(ctx.evidence.map((e) => e.accountName)).toEqual(['Acme Corp', 'Globex', null])
    expect(ctx.scopeEvidence.map((e) => e.id)).toEqual([IN_1, IN_2, IN_3])
    expect(ctx.scopeEvidence[0].excerpt).toBe('We got a bill for 3x our usual spend.')
    // The malformed id is dropped before any lookup; the deleted input's id stays counted
    expect(ctx.signal).toMatchObject({
      accountCount: 2,
      arrTotal: 270_000,
      evidence: [IN_1, IN_2, IN_3, '00000000-0000-4000-8000-0000000000ff'],
    })
    expect(ctx.accounts[0]).toEqual({ name: 'Acme Corp', arr: 150_000, tier: 'Enterprise', inputCount: 1 })
    // No contributor field anywhere in what is sent on
    expect(JSON.stringify(ctx)).not.toContain('contributor')
  })
})

describe('excerptOf', () => {
  it('collapses whitespace and cuts at a word boundary', () => {
    expect(excerptOf('a  b\n\nc')).toBe('a b c')
    expect(excerptOf('alpha beta gamma delta', 13)).toBe('alpha beta')
  })
})

// ---------------------------------------------------------------------------
// GET /api/signals/[id]/agent-brief
// ---------------------------------------------------------------------------

describe('GET /api/signals/[id]/agent-brief', () => {
  it('rejects a malformed id', async () => {
    const res = await GET(request('GET'), params('nope'))
    expect(res.status).toBe(400)
  })

  it('returns 404 for an unknown signal', async () => {
    tableResults.set('signals', [])
    const res = await GET(request('GET'), params())
    expect(res.status).toBe(404)
  })

  it('returns the basic brief before anything is drafted', async () => {
    const res = await GET(request('GET'), params())
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data).toMatchObject({ drafted: false, spec: null, generatedAt: null })
    expect(data.brief).toContain('# No spending limits causes surprise invoices')
    expect(data.prompt).toContain(data.brief.trimEnd())
    expect(mockScopeSignal).not.toHaveBeenCalled()
  })

  it('renders the stored spec', async () => {
    const generatedAt = new Date('2026-11-30T10:00:00Z')
    tableResults.set('signals', [{ ...baseSignal, agentSpec: storedSpec, agentSpecGeneratedAt: generatedAt }])
    const data = await (await GET(request('GET'), params())).json()
    expect(data).toMatchObject({ drafted: true, generatedAt: generatedAt.toISOString() })
    expect(data.brief).toContain('# Add spending caps')
    expect(data.brief).toContain('"We got a bill for 3x our usual spend" — Acme Corp')
  })
})

// ---------------------------------------------------------------------------
// POST /api/signals/[id]/agent-brief
// ---------------------------------------------------------------------------

describe('POST /api/signals/[id]/agent-brief', () => {
  it('drafts with the configured provider, stores the spec and returns the brief', async () => {
    const res = await POST(request('POST'), params())
    expect(res.status).toBe(200)

    const scopeInput = mockScopeSignal.mock.calls[0][0]
    expect(scopeInput).toMatchObject({
      statement: baseSignal.statement,
      accountCount: 2,
      arrTotal: 270_000,
      currency: 'USD',
      totalEvidence: 3,
      productContext: 'Billing page exists',
    })
    expect(scopeInput.evidence).toHaveLength(3)

    expect(mockUpdateSet).toHaveBeenCalledOnce()
    const set = mockUpdateSet.mock.calls[0][0]
    expect(set.agentSpec).toEqual(storedSpec)
    expect(set.agentSpecGeneratedAt).toBeInstanceOf(Date)

    const data = await res.json()
    expect(data.drafted).toBe(true)
    expect(data.brief).toContain('- [ ] Admins can set a cap')
  })

  it('maps a rate limit to 429 and stores nothing', async () => {
    mockScopeSignal.mockRejectedValueOnce(new LLMRateLimitError('anthropic', 'scopeSignal'))
    const res = await POST(request('POST'), params())
    expect(res.status).toBe(429)
    expect(mockUpdateSet).not.toHaveBeenCalled()
  })

  it('explains unusable model output', async () => {
    mockScopeSignal.mockRejectedValueOnce(
      new LLMError('Unexpected token', 'anthropic', 'scopeSignal', new SyntaxError('Unexpected token')),
    )
    const res = await POST(request('POST'), params())
    expect(res.status).toBe(502)
    expect((await res.json()).error).toMatch(/could not be used/)
  })

  it('passes on provider setup errors', async () => {
    mockGetProvider.mockRejectedValueOnce(new Error('Anthropic API key not configured.'))
    const res = await POST(request('POST'), params())
    expect(res.status).toBe(500)
    expect((await res.json()).error).toBe('Anthropic API key not configured.')
  })
})
