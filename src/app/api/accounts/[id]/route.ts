import { NextRequest, NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { accounts, inputs } from '@/lib/schema'
import { validateAccountPayload } from '@/lib/accounts'
import { findAccountConflict, syncAccountWeighting } from '@/lib/account-impact'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params
    if (!UUID_REGEX.test(id)) {
      return NextResponse.json({ error: 'Invalid UUID format' }, { status: 400 })
    }

    let body: unknown
    try {
      body = await request.json()
    } catch {
      return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
    }

    const parsed = validateAccountPayload(body, true)
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 422 })
    }

    const [existing] = await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.id, id))
    if (!existing) {
      return NextResponse.json({ error: 'Account not found' }, { status: 404 })
    }

    const conflict = await findAccountConflict(parsed.value.name, parsed.value.domains, id)
    if (conflict) {
      return NextResponse.json({ error: conflict }, { status: 409 })
    }

    const [updated] = await db
      .update(accounts)
      .set({ ...parsed.value, updatedAt: new Date() })
      .where(eq(accounts.id, id))
      .returning()

    // Domains, name or ARR may have changed: re-link inputs and re-weight signals
    const sync = await syncAccountWeighting()

    return NextResponse.json({ account: updated, ...sync })
  } catch (error) {
    console.error('Update account error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params
    if (!UUID_REGEX.test(id)) {
      return NextResponse.json({ error: 'Invalid UUID format' }, { status: 400 })
    }

    const [existing] = await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.id, id))
    if (!existing) {
      return NextResponse.json({ error: 'Account not found' }, { status: 404 })
    }

    // Unlink this account's inputs and hand them back to automatic matching
    // (a hand-set link to a deleted account shouldn't pin them to "none"),
    // then delete the account and re-weight signals that relied on it.
    // db.batch runs both statements in one transaction on the neon-http driver
    // (which has no interactive transactions).
    await db.batch([
      db.update(inputs).set({ accountId: null, accountMatchedBy: null }).where(eq(inputs.accountId, id)),
      db.delete(accounts).where(eq(accounts.id, id)),
    ])

    const sync = await syncAccountWeighting()

    return NextResponse.json({ success: true, ...sync })
  } catch (error) {
    console.error('Delete account error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
