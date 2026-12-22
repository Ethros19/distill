import { NextRequest, NextResponse } from 'next/server'
import { eq, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { inputs, signals, accounts } from '@/lib/schema'
import { getStreams } from '@/lib/stream-config'
import { refreshSignalImpact, signalIdsForInput, resolveAccountLink } from '@/lib/account-impact'

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params

    if (!UUID_REGEX.test(id)) {
      return NextResponse.json({ error: 'Invalid UUID format' }, { status: 400 })
    }

    const body = await request.json()
    const { notes, is_feedback, stream, account_id } = body as {
      notes?: string
      is_feedback?: boolean
      stream?: string | null
      account_id?: string | null
    }

    // At least one field must be provided
    if (notes === undefined && is_feedback === undefined && stream === undefined && account_id === undefined) {
      return NextResponse.json(
        { error: 'At least one of notes, is_feedback, stream, or account_id must be provided' },
        { status: 400 },
      )
    }

    // Validate types
    if (notes !== undefined && notes !== null && typeof notes !== 'string') {
      return NextResponse.json({ error: 'notes must be a string or null' }, { status: 400 })
    }
    if (is_feedback !== undefined && typeof is_feedback !== 'boolean') {
      return NextResponse.json({ error: 'is_feedback must be a boolean' }, { status: 400 })
    }
    if (stream !== undefined && stream !== null) {
      const ids = (await getStreams()).map((s) => s.id)
      if (!ids.includes(stream)) {
        return NextResponse.json({ error: `stream must be one of: ${ids.join(', ')} or null` }, { status: 400 })
      }
    }
    if (
      account_id !== undefined &&
      account_id !== null &&
      account_id !== 'auto' &&
      (typeof account_id !== 'string' || !UUID_REGEX.test(account_id))
    ) {
      return NextResponse.json({ error: 'account_id must be an account UUID, "auto", or null' }, { status: 400 })
    }
    if (typeof account_id === 'string' && account_id !== 'auto') {
      const [account] = await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.id, account_id))
      if (!account) {
        return NextResponse.json({ error: 'Account not found' }, { status: 404 })
      }
    }

    // Check input exists
    const [existing] = await db
      .select({ id: inputs.id, contributor: inputs.contributor })
      .from(inputs)
      .where(eq(inputs.id, id))

    if (!existing) {
      return NextResponse.json({ error: 'Input not found' }, { status: 404 })
    }

    // Build update object from provided fields
    const updateObj: Record<string, unknown> = {}
    if (notes !== undefined) updateObj.notes = notes
    if (is_feedback !== undefined) updateObj.isFeedback = is_feedback
    if (stream !== undefined) updateObj.stream = stream
    if (account_id === 'auto') {
      // Hand the link back to automatic matching
      const link = await resolveAccountLink(existing.contributor)
      updateObj.accountId = link.accountId ?? null
      updateObj.accountMatchedBy = link.accountMatchedBy ?? null
    } else if (account_id !== undefined) {
      // A hand-set link (including "no account") is never overwritten by auto-matching
      updateObj.accountId = account_id
      updateObj.accountMatchedBy = 'manual'
    }

    const [updated] = await db
      .update(inputs)
      .set(updateObj)
      .where(eq(inputs.id, id))
      .returning()

    // Re-weight signals that cite this input. Logged, never fails the request.
    if (account_id !== undefined) {
      try {
        await refreshSignalImpact(await signalIdsForInput(id))
      } catch (err) {
        console.error('[inputs] signal re-weighting failed:', err instanceof Error ? err.message : err)
      }
    }

    return NextResponse.json(updated, { status: 200 })
  } catch (error) {
    console.error('Patch input error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params

    if (!UUID_REGEX.test(id)) {
      return NextResponse.json({ error: 'Invalid UUID format' }, { status: 400 })
    }

    const force = new URL(request.url).searchParams.get('force') === 'true'

    const [existing] = await db
      .select({ id: inputs.id })
      .from(inputs)
      .where(eq(inputs.id, id))

    if (!existing) {
      return NextResponse.json({ error: 'Input not found' }, { status: 404 })
    }

    // Check for dependent signals
    const dependentSignals = await db
      .select({ id: signals.id })
      .from(signals)
      .where(sql`${signals.evidence}::jsonb @> ${JSON.stringify([id])}::jsonb`)

    if (dependentSignals.length > 0 && !force) {
      return NextResponse.json(
        { error: 'Input is referenced in synthesized signals' },
        { status: 409 }
      )
    }

    if (dependentSignals.length > 0 && force) {
      // Strip the input UUID from evidence arrays, then delete. neon-http has
      // no interactive transactions; db.batch runs both as one transaction.
      await db.batch([
        db.execute(
          sql`UPDATE signals SET evidence = COALESCE(
            (SELECT jsonb_agg(elem) FROM jsonb_array_elements(evidence) AS elem WHERE elem != to_jsonb(${id}::text)),
            '[]'::jsonb
          ) WHERE evidence::jsonb @> ${JSON.stringify([id])}::jsonb`
        ),
        db.delete(inputs).where(eq(inputs.id, id)),
      ])

      // Those signals lost evidence, so their account and ARR weighting may have
      // changed. Best effort: the delete already happened.
      try {
        await refreshSignalImpact(dependentSignals.map((s) => s.id))
      } catch (error) {
        console.error('Re-weighting signals after input delete failed:', error instanceof Error ? error.message : error)
      }
      return NextResponse.json({ success: true, strippedSignals: dependentSignals.length }, { status: 200 })
    }

    // No dependent signals — simple delete, no transaction needed
    await db.delete(inputs).where(eq(inputs.id, id))
    return NextResponse.json({ success: true, strippedSignals: 0 }, { status: 200 })
  } catch (error) {
    console.error('Delete input error:', error instanceof Error ? error.message : error)
    console.error('Stack:', error instanceof Error ? error.stack : 'N/A')
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
