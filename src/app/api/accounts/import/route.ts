import { NextRequest, NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { accounts } from '@/lib/schema'
import { accountNameKey, parseAccountsCsv } from '@/lib/accounts'
import { syncAccountWeighting } from '@/lib/account-impact'

const MAX_CSV_BYTES = 1_000_000
const MAX_ROWS = 5_000

/**
 * POST /api/accounts/import  { csv: string }
 *
 * Upserts accounts from a pasted CSV (e.g. a CRM export). Rows are matched to
 * existing accounts by name, case-insensitively. An existing account keeps
 * any field the CSV leaves blank, and its domains are merged with the CSV's.
 * A domain already owned by a different account is skipped and reported.
 */
export async function POST(request: NextRequest) {
  try {
    let body: { csv?: unknown }
    try {
      body = await request.json()
    } catch {
      return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
    }

    if (typeof body.csv !== 'string' || !body.csv.trim()) {
      return NextResponse.json({ error: 'csv must be a non-empty string' }, { status: 422 })
    }
    if (body.csv.length > MAX_CSV_BYTES) {
      return NextResponse.json({ error: 'CSV is too large (max 1 MB)' }, { status: 413 })
    }

    const { rows, errors } = parseAccountsCsv(body.csv)
    if (rows.length === 0) {
      return NextResponse.json({ error: errors[0]?.message ?? 'No account rows found', errors }, { status: 422 })
    }
    if (rows.length > MAX_ROWS) {
      return NextResponse.json({ error: `Too many rows (max ${MAX_ROWS})` }, { status: 413 })
    }

    const existing = await db
      .select({ id: accounts.id, name: accounts.name, domains: accounts.domains })
      .from(accounts)
    const byName = new Map(existing.map((a) => [accountNameKey(a.name), a]))
    // Domain → owning account key, kept current as rows are applied
    const domainOwner = new Map<string, string>()
    for (const a of existing) for (const d of a.domains ?? []) domainOwner.set(d, accountNameKey(a.name))

    const warnings: { name: string; message: string }[] = []
    let created = 0
    let updated = 0

    for (const row of rows) {
      const key = accountNameKey(row.name)
      const match = byName.get(key)

      const domains: string[] = []
      for (const d of row.domains) {
        const owner = domainOwner.get(d)
        if (owner && owner !== key) {
          warnings.push({ name: row.name, message: `${d} already belongs to another account, skipped` })
          continue
        }
        domains.push(d)
      }

      if (match) {
        const merged = [...new Set([...(match.domains ?? []), ...domains])]
        const set: Partial<typeof accounts.$inferInsert> = { domains: merged, updatedAt: new Date() }
        if (row.arr !== null) set.arr = row.arr
        if (row.tier !== null) set.tier = row.tier
        await db.update(accounts).set(set).where(eq(accounts.id, match.id))
        match.domains = merged
        updated++
      } else {
        const [inserted] = await db
          .insert(accounts)
          .values({ name: row.name, domains, arr: row.arr, tier: row.tier })
          .returning({ id: accounts.id, name: accounts.name, domains: accounts.domains })
        byName.set(key, inserted)
        created++
      }
      for (const d of domains) domainOwner.set(d, key)
    }

    // Link existing feedback to the new/updated accounts and re-weight signals
    const sync = await syncAccountWeighting()

    return NextResponse.json({
      created,
      updated,
      ...sync,
      errors,
      warnings,
    })
  } catch (error) {
    console.error('Import accounts error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
