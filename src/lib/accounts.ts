// ---------------------------------------------------------------------------
// Accounts — pure helpers for linking feedback to customer accounts and
// weighting signals by the accounts and revenue behind their evidence.
//
// Everything in this file is side-effect free so it can be unit tested and
// reused by API routes, the synthesis run, and server components alike.
// Database work lives in lib/account-impact.ts.
// ---------------------------------------------------------------------------

import { getDomain } from 'tldts'
import type { AccountMatchSource } from './schema'

/** Minimal account shape the matching and weighting helpers need. */
export interface AccountLike {
  id: string
  name: string
  domains: string[]
  arr: number | null
  tier?: string | null
}

// ---------------------------------------------------------------------------
// Domains
// ---------------------------------------------------------------------------

/**
 * Consumer mailbox providers. Feedback from these domains never auto-links to
 * an account, since thousands of unrelated people share them.
 */
export const FREE_EMAIL_DOMAINS: ReadonlySet<string> = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'hotmail.co.uk',
  'live.com',
  'msn.com',
  'yahoo.com',
  'yahoo.co.uk',
  'ymail.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'pm.me',
  'gmx.com',
  'gmx.de',
  'mail.com',
  'zoho.com',
  'yandex.com',
  'fastmail.com',
  'hey.com',
  'qq.com',
  '163.com',
  '126.com',
  'yahoo.fr',
  'yahoo.de',
  'yahoo.es',
  'yahoo.it',
  'yahoo.ca',
  'yahoo.com.au',
  'yahoo.co.jp',
  'yahoo.co.in',
  'hotmail.fr',
  'hotmail.de',
  'hotmail.es',
  'hotmail.it',
  'live.co.uk',
  'live.fr',
  'live.de',
  'outlook.fr',
  'outlook.de',
  'web.de',
  't-online.de',
  'gmx.net',
  'gmx.at',
  'gmx.ch',
  'freenet.de',
  'orange.fr',
  'wanadoo.fr',
  'free.fr',
  'laposte.net',
  'libero.it',
  'btinternet.com',
  'sky.com',
  'virginmedia.com',
  'comcast.net',
  'verizon.net',
  'att.net',
  'sbcglobal.net',
  'cox.net',
  'mail.ru',
  'yandex.ru',
  'naver.com',
  'tutanota.com',
  'tuta.io',
])

/**
 * Hosts shared by many unrelated organisations that the public suffix list
 * doesn't cover. A domain under one of these never identifies an account.
 */
const SHARED_HOST_DOMAINS: ReadonlySet<string> = new Set(['onmicrosoft.com', 'mail.onmicrosoft.com'])

/**
 * True for a domain that many unrelated organisations share, so it can't
 * stand for one account: mailbox providers, public suffixes like "co.uk", and
 * hosting platforms like "github.io" or "vercel.app" (their customers get
 * subdomains, and a stored domain also matches its subdomains).
 */
export function isSharedDomain(domain: string): boolean {
  if (FREE_EMAIL_DOMAINS.has(domain) || SHARED_HOST_DOMAINS.has(domain)) return true
  // getDomain is null when the whole domain is itself a public suffix
  return getDomain(domain, { allowPrivateDomains: true }) === null
}

/** Most domains one account can hold. */
export const MAX_ACCOUNT_DOMAINS = 20

const DOMAIN_REGEX = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/

/**
 * Normalize a user-entered domain or URL to a bare lowercase host.
 * "https://www.Acme.com/about" → "acme.com". Returns null if invalid.
 */
export function normalizeDomain(raw: string): string | null {
  let value = raw.trim().toLowerCase()
  if (!value) return null
  // Allow an email address to be pasted in place of a domain
  if (value.includes('@')) value = value.slice(value.lastIndexOf('@') + 1)
  value = value.replace(/^[a-z][a-z0-9+.-]*:\/\//, '') // protocol
  value = value.split(/[/?#]/)[0] // path, query, fragment
  value = value.replace(/:\d+$/, '') // port
  value = value.replace(/^www\./, '')
  value = value.replace(/\.$/, '')
  return DOMAIN_REGEX.test(value) ? value : null
}

/** Normalize, dedupe and drop invalid entries from a list of domains. */
export function normalizeDomains(raw: string[]): string[] {
  const out: string[] = []
  for (const d of raw) {
    const n = normalizeDomain(d)
    if (n && !out.includes(n)) out.push(n)
  }
  return out
}

/** Split a free-text domain list ("acme.com, acme.io; acme.co.uk") into entries. */
export function splitDomainList(raw: string): string[] {
  return raw
    .split(/[\s,;|]+/)
    .map((d) => d.trim())
    .filter(Boolean)
}

const EMAIL_REGEX = /[a-z0-9._%+'-]+@([a-z0-9.-]+\.[a-z]{2,63})/i

/**
 * Pull the email domain out of a contributor string.
 * Handles "jane@acme.com", "Jane Doe <jane@acme.com>" and similar.
 */
export function extractEmailDomain(contributor: string | null | undefined): string | null {
  if (!contributor) return null
  const match = contributor.match(EMAIL_REGEX)
  if (!match) return null
  return normalizeDomain(match[1])
}

/** True if `host` is `domain` or a subdomain of it (eu.acme.com → acme.com). */
export function domainMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`)
}

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

export interface AccountMatch {
  accountId: string
  matchedBy: Exclude<AccountMatchSource, 'manual'>
}

function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}

/**
 * Find the account behind a contributor.
 *
 * 1. Email domain (most specific domain wins, so "eu.acme.com" beats
 *    "acme.com" when both are registered). Free mailbox domains never match.
 * 2. Exact, case-insensitive account name — used for sources like Linear
 *    customer requests where the contributor is the customer's name.
 */
/**
 * Contributor values that intake routes fill in when the real author is
 * unknown. They name a channel, not a customer, so they never match by name.
 */
const PLACEHOLDER_CONTRIBUTORS: ReadonlySet<string> = new Set([
  'linkedin',
  'linkedin notification',
  'granola',
  'linear',
  'customer',
  'dashboard',
  'email',
  'anonymous',
  'unknown',
])

export function matchAccount(
  contributor: string | null | undefined,
  accounts: AccountLike[],
): AccountMatch | null {
  if (!contributor || accounts.length === 0) return null

  const host = extractEmailDomain(contributor)
  if (host && !FREE_EMAIL_DOMAINS.has(host)) {
    let best: { account: AccountLike; length: number } | null = null
    for (const account of accounts) {
      for (const domain of account.domains ?? []) {
        if (domainMatches(host, domain) && (!best || domain.length > best.length) && !isSharedDomain(domain)) {
          best = { account, length: domain.length }
        }
      }
    }
    if (best) return { accountId: best.account.id, matchedBy: 'domain' }
  }

  const name = normalizeName(contributor)
  if (name && !PLACEHOLDER_CONTRIBUTORS.has(name)) {
    const byName = accounts.find((a) => normalizeName(a.name) === name)
    if (byName) return { accountId: byName.id, matchedBy: 'name' }
  }

  return null
}

// ---------------------------------------------------------------------------
// Weighting
// ---------------------------------------------------------------------------

/** Points added per distinct account behind a signal. */
export const IMPACT_POINTS_PER_ACCOUNT = 2
/** Points added per tenfold increase in ARR (measured in thousands). */
export const IMPACT_POINTS_PER_ARR_DECADE = 2

/**
 * Blend evidence volume, account breadth and revenue into one ranking score.
 *
 *   impact = strength
 *          + 2 × distinct accounts
 *          + 2 × log10(1 + ARR / 1,000)
 *
 * So each supporting input adds 1, each distinct account adds 2, and revenue
 * adds about 2 points every time it grows tenfold ($10k ≈ +2, $100k ≈ +4,
 * $1M ≈ +6). With no account data the score equals strength, so ranking is
 * unchanged until accounts are set up.
 */
export function computeImpactScore(params: {
  strength: number
  accountCount: number
  arrTotal: number
}): number {
  const strength = Math.max(0, params.strength || 0)
  const accountCount = Math.max(0, params.accountCount || 0)
  const arr = Math.max(0, params.arrTotal || 0)
  const score =
    strength +
    IMPACT_POINTS_PER_ACCOUNT * accountCount +
    IMPACT_POINTS_PER_ARR_DECADE * Math.log10(1 + arr / 1000)
  return Math.round(score * 100) / 100
}

export interface SignalAccountSummary {
  accountId: string
  name: string
  arr: number | null
  tier: string | null
  /** Number of this signal's evidence inputs from this account */
  inputCount: number
}

export interface SignalImpact {
  accountCount: number
  arrTotal: number
  impactScore: number
  accounts: SignalAccountSummary[]
}

/**
 * Summarize the accounts behind a signal's evidence. Each account is counted
 * once and its ARR added once, however many inputs it contributed.
 * Accounts are returned largest ARR first, then by input count.
 */
export function summarizeSignalImpact(
  strength: number,
  evidenceInputs: { accountId: string | null }[],
  accountsById: Map<string, AccountLike>,
): SignalImpact {
  const perAccount = new Map<string, SignalAccountSummary>()
  for (const input of evidenceInputs) {
    if (!input.accountId) continue
    const account = accountsById.get(input.accountId)
    if (!account) continue
    const entry = perAccount.get(account.id)
    if (entry) {
      entry.inputCount++
    } else {
      perAccount.set(account.id, {
        accountId: account.id,
        name: account.name,
        arr: account.arr,
        tier: account.tier ?? null,
        inputCount: 1,
      })
    }
  }

  const summaries = [...perAccount.values()].sort(
    (a, b) => (b.arr ?? 0) - (a.arr ?? 0) || b.inputCount - a.inputCount || a.name.localeCompare(b.name),
  )
  const accountCount = summaries.length
  const arrTotal = summaries.reduce((sum, a) => sum + (a.arr ?? 0), 0)

  return {
    accountCount,
    arrTotal,
    impactScore: computeImpactScore({ strength, accountCount, arrTotal }),
    accounts: summaries,
  }
}

// ---------------------------------------------------------------------------
// Money
// ---------------------------------------------------------------------------

export { revenueCurrency, formatRevenue } from './revenue'

/** Largest ARR accepted for one account (one trillion). Keeps sums well inside bigint and float precision. */
export const MAX_ACCOUNT_ARR = 1_000_000_000_000

/**
 * Parse a human-entered amount: "$120,000", "120k", "1.2m", "£50K", "75000".
 * Returns a whole number, or null if empty/unparseable.
 */
export function parseRevenue(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null
  if (typeof raw === 'number') return Number.isFinite(raw) && raw >= 0 ? Math.round(raw) : null
  const value = raw.trim().toLowerCase().replace(/[\s,_]/g, '')
  if (!value) return null
  const match = value.match(/^[^\d.-]*(-?\d+(?:\.\d+)?)([kmb])?[a-z]*$/)
  if (!match) return null
  const multiplier = match[2] === 'k' ? 1_000 : match[2] === 'm' ? 1_000_000 : match[2] === 'b' ? 1_000_000_000 : 1
  const amount = parseFloat(match[1]) * multiplier
  if (!Number.isFinite(amount) || amount < 0) return null
  return Math.round(amount)
}

// ---------------------------------------------------------------------------
// CSV import
// ---------------------------------------------------------------------------

export interface ParsedAccountRow {
  name: string
  domains: string[]
  arr: number | null
  tier: string | null
}

export interface AccountCsvResult {
  rows: ParsedAccountRow[]
  errors: { line: number; message: string }[]
}

/** Minimal RFC 4180 CSV parser (quoted fields, escaped quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        field += char
      }
      continue
    }
    if (char === '"') {
      inQuotes = true
    } else if (char === ',') {
      row.push(field)
      field = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else {
      field += char
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''))
}

// Header aliases, lowercased with non-letters stripped. Covers common CRM
// exports (Attio, HubSpot, Salesforce) as well as hand-written sheets.
const HEADER_ALIASES: Record<keyof ParsedAccountRow, string[]> = {
  name: ['name', 'account', 'accountname', 'company', 'companyname', 'organization', 'organisation', 'customer', 'record'],
  domains: ['domain', 'domains', 'website', 'websites', 'url', 'emaildomain', 'emaildomains', 'companydomain', 'companydomains'],
  arr: ['arr', 'revenue', 'annualrevenue', 'annualrecurringrevenue', 'mrrx12', 'contractvalue', 'acv', 'dealvalue', 'value', 'amount'],
  tier: ['tier', 'segment', 'plan', 'type', 'customertier', 'size'],
}

function headerKey(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, '')
}

/**
 * Parse a pasted CSV of accounts. The first row must be a header containing
 * at least a name column; domain, ARR and tier columns are optional.
 * A domain cell may hold several domains separated by commas, semicolons or
 * spaces. MRR columns are converted to ARR (× 12).
 */
export function parseAccountsCsv(text: string): AccountCsvResult {
  const table = parseCsv(text)
  const errors: AccountCsvResult['errors'] = []
  if (table.length === 0) {
    return { rows: [], errors: [{ line: 1, message: 'The CSV is empty' }] }
  }

  const headers = table[0].map(headerKey)
  const findColumn = (field: keyof ParsedAccountRow) =>
    headers.findIndex((h) => HEADER_ALIASES[field].includes(h))

  const nameCol = findColumn('name')
  const domainCol = findColumn('domains')
  let arrCol = findColumn('arr')
  const mrrCol = headers.findIndex((h) => h === 'mrr' || h === 'monthlyrevenue' || h === 'monthlyrecurringrevenue')
  const tierCol = findColumn('tier')
  const arrFromMrr = arrCol === -1 && mrrCol !== -1
  if (arrFromMrr) arrCol = mrrCol

  if (nameCol === -1) {
    return {
      rows: [],
      errors: [{ line: 1, message: 'No name column found. Add a header row with a "name" (or "company") column.' }],
    }
  }

  const rows: ParsedAccountRow[] = []
  const seen = new Map<string, number>()

  for (let i = 1; i < table.length; i++) {
    const line = i + 1
    const cells = table[i]
    const name = (cells[nameCol] ?? '').trim()
    if (!name) {
      errors.push({ line, message: 'Missing account name' })
      continue
    }
    if (name.length > 200) {
      errors.push({ line, message: 'Account name is longer than 200 characters' })
      continue
    }

    const rawDomains = domainCol === -1 ? [] : splitDomainList(cells[domainCol] ?? '')
    const invalid = rawDomains.filter((d) => !normalizeDomain(d))
    if (invalid.length > 0) {
      errors.push({ line, message: `Skipped invalid domain${invalid.length > 1 ? 's' : ''}: ${invalid.join(', ')}` })
    }
    const shared = normalizeDomains(rawDomains).filter(isSharedDomain)
    if (shared.length > 0) {
      errors.push({
        line,
        message: `Skipped shared domain${shared.length > 1 ? 's' : ''} that can't identify one account: ${shared.join(', ')}`,
      })
    }
    const domains = normalizeDomains(rawDomains).filter((d) => !isSharedDomain(d)).slice(0, MAX_ACCOUNT_DOMAINS)

    let arr: number | null = null
    const rawArr = arrCol === -1 ? '' : (cells[arrCol] ?? '').trim()
    if (rawArr) {
      arr = parseRevenue(rawArr)
      if (arr === null) {
        errors.push({ line, message: `Could not read revenue "${rawArr}"` })
      } else if (arrFromMrr) {
        arr = arr * 12
      }
      if (arr !== null && arr > MAX_ACCOUNT_ARR) {
        errors.push({ line, message: `Revenue "${rawArr}" is too large, left blank` })
        arr = null
      }
    }

    const tier = tierCol === -1 ? null : (cells[tierCol] ?? '').trim().slice(0, 50) || null

    // Later rows for the same account (case-insensitive) win
    const key = normalizeName(name)
    const row: ParsedAccountRow = { name, domains, arr, tier }
    const existingIndex = seen.get(key)
    if (existingIndex !== undefined) {
      rows[existingIndex] = row
    } else {
      seen.set(key, rows.length)
      rows.push(row)
    }
  }

  return { rows, errors }
}

/** Case-insensitive account-name key, shared by import upserts. */
export function accountNameKey(name: string): string {
  return normalizeName(name)
}

// ---------------------------------------------------------------------------
// API payload validation
// ---------------------------------------------------------------------------

export interface AccountPayload {
  name?: string
  domains?: string[]
  arr?: number | null
  tier?: string | null
  notes?: string | null
}

/**
 * Validate an account create/update body. Domains may be sent as an array or
 * a free-text list; ARR may be a number or a string like "120k".
 * With `partial`, every field is optional (PATCH); otherwise name is required.
 */
export function validateAccountPayload(
  body: unknown,
  partial: boolean,
): { ok: true; value: AccountPayload } | { ok: false; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Body must be a JSON object' }
  }
  const raw = body as Record<string, unknown>
  const value: AccountPayload = {}

  if (raw.name !== undefined) {
    if (typeof raw.name !== 'string' || !raw.name.trim()) return { ok: false, error: 'name must be a non-empty string' }
    if (raw.name.trim().length > 200) return { ok: false, error: 'name must be 200 characters or fewer' }
    value.name = raw.name.trim()
  } else if (!partial) {
    return { ok: false, error: 'name is required' }
  }

  if (raw.domains !== undefined && raw.domains !== null) {
    let list: string[]
    if (typeof raw.domains === 'string') list = splitDomainList(raw.domains)
    else if (Array.isArray(raw.domains) && raw.domains.every((d) => typeof d === 'string')) list = raw.domains as string[]
    else return { ok: false, error: 'domains must be an array of strings or a comma-separated string' }
    const invalid = list.filter((d) => !normalizeDomain(d))
    if (invalid.length > 0) return { ok: false, error: `Invalid domain: ${invalid.join(', ')}` }
    const domains = normalizeDomains(list)
    if (domains.length > MAX_ACCOUNT_DOMAINS) {
      return { ok: false, error: `An account can have at most ${MAX_ACCOUNT_DOMAINS} domains` }
    }
    const shared = domains.filter(isSharedDomain)
    if (shared.length > 0) {
      return {
        ok: false,
        error: `${shared.join(', ')} ${shared.length > 1 ? 'are' : 'is'} shared by many organisations and can't identify an account`,
      }
    }
    value.domains = domains
  } else if (raw.domains === null) {
    value.domains = []
  }

  if (raw.arr !== undefined) {
    if (raw.arr === null || raw.arr === '') {
      value.arr = null
    } else {
      const arr = parseRevenue(raw.arr as string | number)
      if (arr === null) return { ok: false, error: 'arr must be a non-negative amount' }
      if (arr > MAX_ACCOUNT_ARR) return { ok: false, error: 'arr is too large' }
      value.arr = arr
    }
  }

  if (raw.tier !== undefined) {
    if (raw.tier !== null && typeof raw.tier !== 'string') return { ok: false, error: 'tier must be a string or null' }
    value.tier = typeof raw.tier === 'string' ? raw.tier.trim().slice(0, 50) || null : null
  }

  if (raw.notes !== undefined) {
    if (raw.notes !== null && typeof raw.notes !== 'string') return { ok: false, error: 'notes must be a string or null' }
    value.notes = typeof raw.notes === 'string' ? raw.notes.trim() || null : null
  }

  if (partial && Object.keys(value).length === 0) {
    return { ok: false, error: 'Provide at least one of name, domains, arr, tier, notes' }
  }

  return { ok: true, value }
}

// ---------------------------------------------------------------------------
// Evidence ids
// ---------------------------------------------------------------------------

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * A signal's evidence ids that can be looked up. Evidence is whatever ids the
 * synthesis model returned, and one malformed id would make a uuid query
 * throw for every signal in it, so anything that isn't a UUID is dropped.
 */
export function validEvidenceIds(evidence: unknown): string[] {
  if (!Array.isArray(evidence)) return []
  return [...new Set(evidence.filter((id): id is string => typeof id === 'string' && UUID_REGEX.test(id)))]
}
