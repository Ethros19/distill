import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { signals, inputs } from '@/lib/schema'
import {
  verifyLinearWebhook,
  mapLinearStateToSignalStatus,
} from '@/lib/linear'
import { getLinearConfig } from '@/lib/integration-config'
import {
  formatComment,
  formatCustomerRequest,
  formatDocument,
  formatInitiativeUpdate,
  formatIssue,
  formatProjectUpdate,
} from '@/lib/linear-format'
import { structureLater } from '@/lib/structure-later'
import { resolveAccountLink } from '@/lib/account-impact'

/** Leaves room to structure the input after responding */
export const maxDuration = 60

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text()
    const signature = request.headers.get('linear-signature') ?? ''

    const linear = await getLinearConfig()
    if (!signature || !verifyLinearWebhook(rawBody, signature, linear.webhookSecret)) {
      return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
    }

    let event: {
      action: string
      type: string
      data: Record<string, unknown>
      updatedFrom?: Record<string, unknown>
    }

    try {
      event = JSON.parse(rawBody)
    } catch {
      return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
    }

    // --- Two-way sync: Issue status changes → update linked signal ---
    if (event.type === 'Issue' && event.action === 'update' && event.updatedFrom) {
      const stateChanged = 'stateId' in (event.updatedFrom ?? {})

      if (stateChanged) {
        const issueId = event.data.id as string
        const state = event.data.state as { type?: string } | undefined
        const stateType = state?.type

        if (issueId && stateType) {
          const newStatus = mapLinearStateToSignalStatus(stateType)

          if (newStatus) {
            const [signal] = await db
              .select({ id: signals.id, status: signals.status })
              .from(signals)
              .where(eq(signals.linearIssueId, issueId))

            if (signal && signal.status !== newStatus) {
              await db
                .update(signals)
                .set({ status: newStatus })
                .where(eq(signals.id, signal.id))

              return NextResponse.json({
                handled: true,
                action: 'status_sync',
                signalId: signal.id,
                newStatus,
              })
            }
          }
        }
      }
    }

    // --- Linear as intake source ---
    if (linear.intakeEnabled && event.action === 'create') {
      let result: string | null = null

      switch (event.type) {
        case 'Issue':
          result = await ingestLinearContent({
            content: formatIssue(event.data),
            source: 'linear',
            contributor: (event.data.creatorId as string) ?? 'linear',
            notes: event.data.url as string | undefined,
          })
          break

        case 'Comment':
          result = await ingestLinearContent({
            content: formatComment(event.data),
            source: 'linear',
            contributor: (event.data.userId as string) ?? 'linear',
            notes: (event.data.url as string) ?? undefined,
          })
          break

        case 'CustomerNeed':
          result = await ingestLinearContent({
            content: formatCustomerRequest(event.data),
            source: 'linear-customer-request',
            contributor: (event.data.customerName as string) ?? 'customer',
            notes: event.data.url as string | undefined,
            isFeedback: true,
          })
          break

        case 'ProjectUpdate':
          result = await ingestLinearContent({
            content: formatProjectUpdate(event.data),
            source: 'linear-project-update',
            contributor: (event.data.userId as string) ?? 'linear',
            notes: event.data.url as string | undefined,
          })
          break

        case 'InitiativeUpdate':
          result = await ingestLinearContent({
            content: formatInitiativeUpdate(event.data),
            source: 'linear-initiative',
            contributor: (event.data.userId as string) ?? 'linear',
            notes: event.data.url as string | undefined,
          })
          break

        case 'Document':
          result = await ingestLinearContent({
            content: formatDocument(event.data),
            source: 'linear-document',
            contributor: (event.data.creatorId as string) ?? 'linear',
            notes: event.data.url as string | undefined,
          })
          break
      }

      if (result) {
        return NextResponse.json({
          handled: true,
          action: `intake_${event.type.toLowerCase()}`,
          inputId: result,
        })
      }
    }

    return NextResponse.json({ handled: false, reason: 'no_matching_handler' })
  } catch (error) {
    console.error('Linear webhook error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// --- Shared ingest logic ---

interface IngestParams {
  content: string
  source: string
  contributor: string
  notes?: string
  isFeedback?: boolean
}

async function ingestLinearContent(params: IngestParams): Promise<string | null> {
  if (!params.content) return null

  const contentHash = crypto.createHash('sha256').update(params.content).digest('hex')

  const existing = await db.query.inputs.findFirst({
    where: eq(inputs.contentHash, contentHash),
  })
  if (existing) return null

  // Customer requests carry the customer's name, which can match an account
  const accountLink = await resolveAccountLink(params.contributor)

  const [inserted] = await db
    .insert(inputs)
    .values({
      rawContent: params.content,
      source: params.source,
      contributor: params.contributor,
      contentHash,
      status: 'unprocessed',
      isFeedback: params.isFeedback ?? false,
      notes: params.notes ? `Linear: ${params.notes}` : undefined,
      ...accountLink,
    })
    .returning()

  structureLater([{ id: inserted.id, content: params.content, source: params.source, contributor: params.contributor }])

  return inserted.id
}
