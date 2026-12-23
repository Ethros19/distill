import crypto from 'crypto'
import { and, count, desc, eq, inArray } from 'drizzle-orm'
import { resolveAccountLink } from '@/lib/account-impact'
import { db } from '@/lib/db'
import { getLinearConfig } from '@/lib/integration-config'
import {
  formatComment,
  formatCustomerRequest,
  formatDocument,
  formatInitiativeUpdate,
  formatIssue,
  formatProjectUpdate,
} from '@/lib/linear-format'
import { inputs } from '@/lib/schema'
import { LINEAR_SOURCES } from '@/lib/source-roles'
import { structureNow } from '@/lib/structure-later'

/** Import past Linear activity, for what the webhook missed or predates it. */

const PAGE = 50
const STRUCTURE_BATCH = 60
const STRUCTURE_CONCURRENCY = 10

type Node = Record<string, unknown> & { createdAt: string; url?: string | null }
type Ref = { id?: string; name?: string } | null | undefined

interface Kind {
  source: string
  fields: string
  filter: string
  format: (n: Node) => string
  contributor: (n: Node) => string
}

const KINDS = {
  issues: {
    source: 'linear',
    filter: 'IssueFilter',
    fields: 'identifier title description trashed creator { id }',
    format: (n) => (n.trashed ? '' : formatIssue(n)),
    contributor: (n) => (n.creator as Ref)?.id ?? 'linear',
  },
  comments: {
    source: 'linear',
    filter: 'CommentFilter',
    fields: 'body user { id } issue { identifier }',
    format: formatComment,
    contributor: (n) => (n.user as Ref)?.id ?? 'linear',
  },
  customerNeeds: {
    source: 'linear-customer-request',
    filter: 'CustomerNeedFilter',
    fields: 'body priority customer { name }',
    format: (n) => formatCustomerRequest({ ...n, customerName: (n.customer as Ref)?.name }),
    contributor: (n) => (n.customer as Ref)?.name ?? 'customer',
  },
  projectUpdates: {
    source: 'linear-project-update',
    filter: 'ProjectUpdateFilter',
    fields: 'body health user { id } project { name }',
    format: formatProjectUpdate,
    contributor: (n) => (n.user as Ref)?.id ?? 'linear',
  },
  initiativeUpdates: {
    source: 'linear-initiative',
    filter: 'InitiativeUpdateFilter',
    fields: 'body user { id } initiative { name }',
    format: formatInitiativeUpdate,
    contributor: (n) => (n.user as Ref)?.id ?? 'linear',
  },
  documents: {
    source: 'linear-document',
    filter: 'DocumentFilter',
    fields: 'title content trashed creator { id }',
    format: (n) => (n.trashed ? '' : formatDocument(n)),
    contributor: (n) => (n.creator as Ref)?.id ?? 'linear',
  },
} satisfies Record<string, Kind>

export type LinearKind = keyof typeof KINDS
export const LINEAR_KINDS = Object.keys(KINDS) as LinearKind[]

export function buildQuery(kind: LinearKind): string {
  const { filter, fields } = KINDS[kind]
  return `query($filter: ${filter}, $after: String) {
  ${kind}(first: ${PAGE}, after: $after, filter: $filter, includeArchived: true) {
    nodes { createdAt url ${fields} }
    pageInfo { hasNextPage endCursor }
  }
}`
}

export interface ImportPage {
  imported: number
  skipped: number
  /** Where to carry on, or null when everything has been fetched */
  next: { kind: LinearKind; cursor: string | null } | null
}

export class LinearImportError extends Error {}

async function fetchPage(kind: LinearKind, since: Date, cursor: string | null) {
  const { apiKey } = await getLinearConfig()
  if (!apiKey) throw new LinearImportError('No Linear API key is set. Add one on the Integrations page.')
  const res = await fetch('https://api.linear.app/graphql', {
    method: 'POST',
    headers: { Authorization: apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: buildQuery(kind),
      variables: { filter: { createdAt: { gte: since.toISOString() } }, after: cursor },
    }),
    signal: AbortSignal.timeout(30_000),
    cache: 'no-store',
  })
  const body = (await res.json().catch(() => ({}))) as {
    data?: Record<string, { nodes: Node[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } }> | null
    errors?: { message: string; extensions?: { code?: string } }[]
  }
  const page = body.data?.[kind]
  if (page) return page

  // Some plans don't include every kind of item (e.g. customer requests). Nothing to import, so move on.
  if (body.errors?.some((e) => e.extensions?.code === 'FORBIDDEN' && /not available in this workspace/i.test(e.message))) {
    return { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } }
  }

  console.error('[linear-import]', kind, res.status, JSON.stringify(body.errors ?? null))
  const codes = body.errors?.map((e) => `${e.message} ${e.extensions?.code}`).join(' ') ?? ''
  if (res.status === 401 || /authentication/i.test(codes)) {
    throw new LinearImportError('Linear rejected the API key. Create a new one and save it on the Integrations page.')
  }
  if (res.status === 429 || /ratelimited/i.test(codes)) {
    throw new LinearImportError('Linear is limiting requests. Wait an hour, then start again. Nothing is imported twice.')
  }
  throw new LinearImportError('Linear could not send this data. Try again in a few minutes. Nothing is imported twice.')
}

/** Save one page of past items, dated when they were written in Linear. */
export async function importLinearPage(kind: LinearKind, since: Date, cursor: string | null): Promise<ImportPage> {
  const spec: Kind = KINDS[kind]
  const { nodes, pageInfo } = await fetchPage(kind, since, cursor)

  // An item edited since it was imported has a new hash, so match on its link too
  const links = nodes.flatMap((n) => (n.url ? [`Linear: ${n.url}`] : []))
  const known = new Set(
    links.length === 0
      ? []
      : (await db.select({ notes: inputs.notes }).from(inputs).where(inArray(inputs.notes, links))).map((r) => r.notes),
  )

  const rows = []
  for (const node of nodes) {
    const content = spec.format(node)
    const notes = node.url ? `Linear: ${node.url}` : undefined
    if (!content || (notes && known.has(notes))) continue
    const contributor = spec.contributor(node)
    rows.push({
      createdAt: new Date(node.createdAt),
      rawContent: content,
      source: spec.source,
      contributor,
      contentHash: crypto.createHash('sha256').update(content).digest('hex'),
      status: 'unprocessed',
      isFeedback: kind === 'customerNeeds',
      notes,
      ...(kind === 'customerNeeds' ? await resolveAccountLink(contributor) : {}),
    })
  }
  const saved =
    rows.length === 0
      ? []
      : await db.insert(inputs).values(rows).onConflictDoNothing({ target: inputs.contentHash }).returning({ id: inputs.id })

  const following = LINEAR_KINDS[LINEAR_KINDS.indexOf(kind) + 1]
  return {
    imported: saved.length,
    skipped: nodes.length - saved.length,
    next: pageInfo.hasNextPage ? { kind, cursor: pageInfo.endCursor } : following ? { kind: following, cursor: null } : null,
  }
}

const waitingLinear = and(eq(inputs.status, 'unprocessed'), inArray(inputs.source, LINEAR_SOURCES))

export async function countLinearWaiting(): Promise<number> {
  const [row] = await db.select({ n: count() }).from(inputs).where(waitingLinear)
  return row?.n ?? 0
}

/** Run the AI step on the next batch of saved Linear items, newest first. */
export async function structureLinearBatch(): Promise<{ done: number; failed: number; waiting: number }> {
  const rows = await db.select().from(inputs).where(waitingLinear).orderBy(desc(inputs.createdAt)).limit(STRUCTURE_BATCH)
  const { done, failed } = await structureNow(
    rows.map((r) => ({ id: r.id, content: r.rawContent, source: r.source, contributor: r.contributor })),
    STRUCTURE_CONCURRENCY,
  )
  return { done, failed, waiting: await countLinearWaiting() }
}
