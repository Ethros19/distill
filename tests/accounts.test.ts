import { describe, it, expect, afterEach } from 'vitest'
import {
  computeImpactScore,
  extractEmailDomain,
  formatRevenue,
  matchAccount,
  normalizeDomain,
  normalizeDomains,
  parseAccountsCsv,
  parseCsv,
  parseRevenue,
  revenueCurrency,
  splitDomainList,
  summarizeSignalImpact,
  validateAccountPayload,
  validEvidenceIds,
  isSharedDomain,
  MAX_ACCOUNT_ARR,
  type AccountLike,
} from '@/lib/accounts'

const acme: AccountLike = { id: 'a-acme', name: 'Acme Corp', domains: ['acme.com'], arr: 120_000, tier: 'Enterprise' }
const acmeEu: AccountLike = { id: 'a-acme-eu', name: 'Acme Europe', domains: ['eu.acme.com'], arr: 30_000 }
const globex: AccountLike = { id: 'a-globex', name: 'Globex', domains: ['globex.com', 'globex.io'], arr: 45_000 }
const initech: AccountLike = { id: 'a-initech', name: 'Initech', domains: [], arr: null }
const all = [acme, acmeEu, globex, initech]

describe('normalizeDomain', () => {
  it('reduces URLs, emails and mixed case to a bare host', () => {
    expect(normalizeDomain('https://www.Acme.com/about?x=1')).toBe('acme.com')
    expect(normalizeDomain('jane@Acme.COM')).toBe('acme.com')
    expect(normalizeDomain('acme.com:8080')).toBe('acme.com')
    expect(normalizeDomain('  eu.acme.co.uk. ')).toBe('eu.acme.co.uk')
  })

  it('rejects things that are not domains', () => {
    expect(normalizeDomain('')).toBeNull()
    expect(normalizeDomain('localhost')).toBeNull()
    expect(normalizeDomain('not a domain')).toBeNull()
    expect(normalizeDomain('-bad-.com')).toBeNull()
  })

  it('dedupes and drops invalid entries from lists', () => {
    expect(normalizeDomains(['Acme.com', 'www.acme.com', 'nope', 'acme.io'])).toEqual(['acme.com', 'acme.io'])
    expect(splitDomainList('acme.com, acme.io; acme.co.uk  acme.de|acme.fr')).toEqual([
      'acme.com',
      'acme.io',
      'acme.co.uk',
      'acme.de',
      'acme.fr',
    ])
  })
})

describe('extractEmailDomain', () => {
  it('finds the domain in plain and display-name addresses', () => {
    expect(extractEmailDomain('jane@acme.com')).toBe('acme.com')
    expect(extractEmailDomain('Jane Doe <jane.doe+feedback@Mail.Acme.com>')).toBe('mail.acme.com')
  })

  it('returns null when there is no address', () => {
    expect(extractEmailDomain('Jane Doe')).toBeNull()
    expect(extractEmailDomain('')).toBeNull()
    expect(extractEmailDomain(null)).toBeNull()
  })
})

describe('matchAccount', () => {
  it('matches by email domain', () => {
    expect(matchAccount('pm@globex.io', all)).toEqual({ accountId: 'a-globex', matchedBy: 'domain' })
  })

  it('matches subdomains to the parent domain', () => {
    expect(matchAccount('ops@us.acme.com', all)).toEqual({ accountId: 'a-acme', matchedBy: 'domain' })
  })

  it('prefers the most specific registered domain', () => {
    expect(matchAccount('ops@eu.acme.com', all)).toEqual({ accountId: 'a-acme-eu', matchedBy: 'domain' })
    expect(matchAccount('ops@team.eu.acme.com', all)).toEqual({ accountId: 'a-acme-eu', matchedBy: 'domain' })
  })

  it('does not treat look-alike domains as subdomains', () => {
    expect(matchAccount('x@notacme.com', all)).toBeNull()
    expect(matchAccount('x@acme.com.evil.io', all)).toBeNull()
  })

  it('never links shared email providers, even if an account lists one', () => {
    const odd: AccountLike = { id: 'odd', name: 'Odd', domains: ['gmail.com'], arr: 1 }
    expect(matchAccount('someone@gmail.com', [odd])).toBeNull()
  })

  it('never links through a public suffix or shared host an account somehow lists', () => {
    const broad: AccountLike = { id: 'broad', name: 'Broad', domains: ['co.uk', 'github.io'], arr: 1 }
    expect(matchAccount('someone@shop.co.uk', [broad])).toBeNull()
    expect(matchAccount('dev@someone.github.io', [broad])).toBeNull()
  })

  it('never matches a placeholder contributor by name', () => {
    const named: AccountLike[] = [
      { id: 'li', name: 'LinkedIn', domains: [], arr: 1 },
      { id: 'lin', name: 'Linear', domains: [], arr: 1 },
    ]
    expect(matchAccount('LinkedIn', named)).toBeNull()
    expect(matchAccount('linear', named)).toBeNull()
  })

  it('falls back to an exact, case-insensitive account name', () => {
    expect(matchAccount('  initech ', all)).toEqual({ accountId: 'a-initech', matchedBy: 'name' })
    expect(matchAccount('Acme  Corp', all)).toEqual({ accountId: 'a-acme', matchedBy: 'name' })
    expect(matchAccount('Initech Labs', all)).toBeNull()
  })

  it('returns null with no contributor or no accounts', () => {
    expect(matchAccount('', all)).toBeNull()
    expect(matchAccount('jane@acme.com', [])).toBeNull()
  })
})

describe('computeImpactScore', () => {
  it('equals strength when no accounts are behind the signal', () => {
    expect(computeImpactScore({ strength: 5, accountCount: 0, arrTotal: 0 })).toBe(5)
  })

  it('adds 2 per account and about 2 per tenfold ARR', () => {
    // 3 + 2×1 + 2×log10(1 + 9) = 3 + 2 + 2 = 7
    expect(computeImpactScore({ strength: 3, accountCount: 1, arrTotal: 9_000 })).toBe(7)
    // 3 + 2×2 + 2×log10(1 + 99) = 3 + 4 + 4 = 11
    expect(computeImpactScore({ strength: 3, accountCount: 2, arrTotal: 99_000 })).toBe(11)
  })

  it('ranks a few large accounts above many anonymous inputs', () => {
    const noisy = computeImpactScore({ strength: 8, accountCount: 0, arrTotal: 0 })
    const valuable = computeImpactScore({ strength: 3, accountCount: 2, arrTotal: 500_000 })
    expect(valuable).toBeGreaterThan(noisy)
  })

  it('rounds to two decimals and clamps negative input', () => {
    const score = computeImpactScore({ strength: 1, accountCount: 1, arrTotal: 120_000 })
    expect(score).toBe(Math.round((3 + 2 * Math.log10(121)) * 100) / 100)
    expect(computeImpactScore({ strength: -4, accountCount: -1, arrTotal: -10 })).toBe(0)
  })
})

describe('summarizeSignalImpact', () => {
  const byId = new Map(all.map((a) => [a.id, a]))

  it('counts each account and its ARR once, however many inputs it sent', () => {
    const impact = summarizeSignalImpact(
      4,
      [{ accountId: 'a-acme' }, { accountId: 'a-acme' }, { accountId: 'a-globex' }, { accountId: null }],
      byId,
    )
    expect(impact.accountCount).toBe(2)
    expect(impact.arrTotal).toBe(165_000)
    expect(impact.impactScore).toBe(computeImpactScore({ strength: 4, accountCount: 2, arrTotal: 165_000 }))
    expect(impact.accounts.map((a) => [a.name, a.inputCount])).toEqual([
      ['Acme Corp', 2],
      ['Globex', 1],
    ])
  })

  it('ignores links to accounts that no longer exist and treats missing ARR as zero', () => {
    const impact = summarizeSignalImpact(2, [{ accountId: 'gone' }, { accountId: 'a-initech' }], byId)
    expect(impact.accountCount).toBe(1)
    expect(impact.arrTotal).toBe(0)
    expect(impact.accounts[0]).toMatchObject({ name: 'Initech', arr: null, inputCount: 1 })
  })

  it('returns strength as impact with no evidence accounts', () => {
    expect(summarizeSignalImpact(6, [], byId)).toEqual({ accountCount: 0, arrTotal: 0, impactScore: 6, accounts: [] })
  })
})

describe('revenue helpers', () => {
  const original = process.env.REVENUE_CURRENCY
  afterEach(() => {
    if (original === undefined) delete process.env.REVENUE_CURRENCY
    else process.env.REVENUE_CURRENCY = original
  })

  it('parses common human formats', () => {
    expect(parseRevenue('$120,000')).toBe(120_000)
    expect(parseRevenue('120k')).toBe(120_000)
    expect(parseRevenue('1.2m')).toBe(1_200_000)
    expect(parseRevenue('£50K')).toBe(50_000)
    expect(parseRevenue('USD 75,000.40')).toBe(75_000)
    expect(parseRevenue(42_000)).toBe(42_000)
  })

  it('rejects empty, negative and unreadable amounts', () => {
    expect(parseRevenue('')).toBeNull()
    expect(parseRevenue('-5')).toBeNull()
    expect(parseRevenue('lots')).toBeNull()
    expect(parseRevenue(Number.NaN)).toBeNull()
    expect(parseRevenue(null)).toBeNull()
  })

  it('formats compactly in the configured currency', () => {
    expect(formatRevenue(120_000, 'USD')).toBe('$120K')
    expect(formatRevenue(1_500_000, 'USD')).toBe('$1.5M')
    expect(formatRevenue(null)).toBe('—')
    process.env.REVENUE_CURRENCY = 'eur'
    expect(revenueCurrency()).toBe('EUR')
    expect(formatRevenue(2_000)).toBe('€2K')
    process.env.REVENUE_CURRENCY = 'not-a-code'
    expect(revenueCurrency()).toBe('USD')
  })
})

describe('parseCsv', () => {
  it('handles quotes, escaped quotes, CRLF and blank lines', () => {
    const text = 'name,domains\r\n"Acme, Inc.","acme.com, acme.io"\r\n\r\n"Say ""hi""",x.com\n'
    expect(parseCsv(text)).toEqual([
      ['name', 'domains'],
      ['Acme, Inc.', 'acme.com, acme.io'],
      ['Say "hi"', 'x.com'],
    ])
  })
})

describe('parseAccountsCsv', () => {
  it('reads common CRM headers and multi-domain cells', () => {
    const csv = [
      'Company Name,Website,Annual Revenue,Segment',
      'Acme Corp,"https://www.acme.com; acme.io",$120k,Enterprise',
      'Globex,globex.com,45000,',
    ].join('\n')
    const { rows, errors } = parseAccountsCsv(csv)
    expect(errors).toEqual([])
    expect(rows).toEqual([
      { name: 'Acme Corp', domains: ['acme.com', 'acme.io'], arr: 120_000, tier: 'Enterprise' },
      { name: 'Globex', domains: ['globex.com'], arr: 45_000, tier: null },
    ])
  })

  it('converts an MRR column to ARR', () => {
    const { rows } = parseAccountsCsv('name,mrr\nAcme,10000')
    expect(rows[0].arr).toBe(120_000)
  })

  it('prefers an ARR column over MRR when both exist', () => {
    const { rows } = parseAccountsCsv('name,mrr,arr\nAcme,10000,99000')
    expect(rows[0].arr).toBe(99_000)
  })

  it('lets later rows for the same account win', () => {
    const { rows } = parseAccountsCsv('name,arr\nAcme,1000\nACME,2000')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ name: 'ACME', arr: 2_000 })
  })

  it('reports row problems with line numbers and keeps the good parts', () => {
    const csv = ['name,domain,arr', ',x.com,1', 'Acme,"acme.com, not a domain, gmail.com",lots'].join('\n')
    const { rows, errors } = parseAccountsCsv(csv)
    expect(rows).toEqual([{ name: 'Acme', domains: ['acme.com'], arr: null, tier: null }])
    expect(errors.map((e) => e.line)).toEqual([2, 3, 3, 3])
    expect(errors.map((e) => e.message).join(' | ')).toMatch(/Missing account name.*invalid domain.*shared domain.*gmail\.com.*lots/)
  })

  it('skips public suffixes and shared hosts, which would link unrelated senders', () => {
    const csv = 'name,domains\nBroad,"co.uk, github.io, vercel.app, contoso.onmicrosoft.com, onmicrosoft.com, acme.co.uk"'
    const { rows, errors } = parseAccountsCsv(csv)
    expect(rows[0].domains).toEqual(['contoso.onmicrosoft.com', 'acme.co.uk'])
    expect(errors[0].message).toBe(
      "Skipped shared domains that can't identify one account: co.uk, github.io, vercel.app, onmicrosoft.com",
    )
  })

  it('leaves an implausibly large revenue blank instead of failing the import', () => {
    const { rows, errors } = parseAccountsCsv('name,arr\nHuge,99999999999999999999\nBig,2000000000000\nFine,1000000000000')
    expect(rows.map((r) => r.arr)).toEqual([null, null, MAX_ACCOUNT_ARR])
    expect(errors.map((e) => e.line)).toEqual([2, 3])
    expect(errors[0].message).toMatch(/too large/)
  })

  it('requires a name column', () => {
    const { rows, errors } = parseAccountsCsv('domain,arr\nacme.com,1')
    expect(rows).toEqual([])
    expect(errors[0].message).toMatch(/No name column/)
    expect(parseAccountsCsv('').errors[0].message).toMatch(/empty/)
  })
})

describe('validateAccountPayload', () => {
  it('accepts a full create payload and normalizes it', () => {
    const result = validateAccountPayload(
      { name: '  Acme Corp ', domains: 'https://acme.com, acme.io', arr: '120k', tier: ' Enterprise ', notes: '' },
      false,
    )
    expect(result).toEqual({
      ok: true,
      value: { name: 'Acme Corp', domains: ['acme.com', 'acme.io'], arr: 120_000, tier: 'Enterprise', notes: null },
    })
  })

  it('requires a name on create but not on update', () => {
    expect(validateAccountPayload({ arr: 1 }, false)).toEqual({ ok: false, error: 'name is required' })
    expect(validateAccountPayload({ arr: 1 }, true)).toEqual({ ok: true, value: { arr: 1 } })
  })

  it('rejects shared email providers and invalid domains', () => {
    const free = validateAccountPayload({ name: 'X', domains: ['gmail.com'] }, false)
    expect(free.ok).toBe(false)
    if (!free.ok) expect(free.error).toMatch(/gmail\.com is shared by many organisations/)
    const bad = validateAccountPayload({ name: 'X', domains: ['not a domain'] }, false)
    expect(bad.ok).toBe(false)
  })

  it('rejects public suffixes and an ARR above the cap', () => {
    const suffix = validateAccountPayload({ name: 'X', domains: 'acme.com, co.uk' }, false)
    expect(suffix).toEqual({ ok: false, error: "co.uk is shared by many organisations and can't identify an account" })
    expect(validateAccountPayload({ arr: MAX_ACCOUNT_ARR + 1 }, true)).toEqual({ ok: false, error: 'arr is too large' })
    expect(validateAccountPayload({ arr: MAX_ACCOUNT_ARR }, true).ok).toBe(true)
  })

  it('clears fields sent as null or empty', () => {
    expect(validateAccountPayload({ domains: null, arr: '', tier: null }, true)).toEqual({
      ok: true,
      value: { domains: [], arr: null, tier: null },
    })
  })

  it('rejects bad shapes', () => {
    expect(validateAccountPayload(null, false).ok).toBe(false)
    expect(validateAccountPayload([], false).ok).toBe(false)
    expect(validateAccountPayload({ name: 'X', arr: 'lots' }, false).ok).toBe(false)
    expect(validateAccountPayload({ name: 'X', domains: 5 }, false).ok).toBe(false)
    expect(validateAccountPayload({}, true).ok).toBe(false)
  })
})

describe('isSharedDomain', () => {
  it('flags mailbox providers, public suffixes and hosting platforms, not company domains', () => {
    for (const d of ['gmail.com', 'yahoo.fr', 'web.de', 'co.uk', 'com.au', 'github.io', 'vercel.app', 'onmicrosoft.com']) {
      expect(isSharedDomain(d), d).toBe(true)
    }
    for (const d of ['acme.com', 'acme.co.uk', 'acme.github.io', 'contoso.onmicrosoft.com', 'eu.acme.com']) {
      expect(isSharedDomain(d), d).toBe(false)
    }
  })
})

describe('validEvidenceIds', () => {
  it('keeps UUIDs once, in order, and drops anything a uuid query would reject', () => {
    const a = '11111111-1111-4111-8111-111111111111'
    const b = '22222222-2222-4222-8222-222222222222'
    expect(validEvidenceIds([a, 'id1', b, a, '', 42, null, `${a}x`])).toEqual([a, b])
    expect(validEvidenceIds(null)).toEqual([])
    expect(validEvidenceIds('not-an-array')).toEqual([])
  })
})
