import { NextRequest, NextResponse } from 'next/server'
import { asc, count, eq, isNotNull } from 'drizzle-orm'
import { db } from '@/lib/db'
import { accounts, inputs } from '@/lib/schema'
import { validateAccountPayload } from '@/lib/accounts'
import { findAccountConflict, syncAccountWeighting } from '@/lib/account-impact'

export async function GET() {
  try {
    const [rows, counts] = await Promise.all([
      db.select().from(accounts).orderBy(asc(accounts.name)),
      db
        .select({ accountId: inputs.accountId, inputCount: count() })
        .from(inputs)
        .where(isNotNull(inputs.accountId))
        .groupBy(inputs.accountId),
    ])
    const countById = new Map(counts.map((c) => [c.accountId, Number(c.inputCount)]))
    return NextResponse.json({
      accounts: rows.map((a) => ({ ...a, inputCount: countById.get(a.id) ?? 0 })),
    })
  } catch (error) {
    console.error('List accounts error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    let body: unknown
    try {
      body = await request.json()
    } catch {
      return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
    }

    const parsed = validateAccountPayload(body, false)
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 422 })
    }

    const conflict = await findAccountConflict(parsed.value.name, parsed.value.domains)
    if (conflict) {
      return NextResponse.json({ error: conflict }, { status: 409 })
    }

    const [created] = await db
      .insert(accounts)
      .values({
        name: parsed.value.name!,
        domains: parsed.value.domains ?? [],
        arr: parsed.value.arr ?? null,
        tier: parsed.value.tier ?? null,
        notes: parsed.value.notes ?? null,
      })
      .returning()

    // Link existing feedback from this account and re-weight signals
    const sync = await syncAccountWeighting()

    const [{ inputCount }] = await db
      .select({ inputCount: count() })
      .from(inputs)
      .where(eq(inputs.accountId, created.id))

    return NextResponse.json(
      { account: { ...created, inputCount: Number(inputCount) }, ...sync },
      { status: 201 },
    )
  } catch (error) {
    console.error('Create account error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
