export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { eq } from 'drizzle-orm'
import { redirect } from 'next/navigation'
import { getCurrentAccess } from '@/lib/current-access'
import { db } from '@/lib/db'
import { hasRole } from '@/lib/permissions'
import { settings } from '@/lib/schema'
import { getWebsiteScan } from '@/lib/website-scan'
import { getDocuments } from '@/lib/existing-work'
import { DocumentsEditor } from './documents-editor'
import { ProductContextEditor } from './product-context-editor'

export const metadata: Metadata = { title: 'Product Context | Distill' }

export default async function ProductContextPage() {
  const access = await getCurrentAccess()
  if (!access || !hasRole(access.role, 'contentAdmin')) redirect('/dashboard')
  const [[row], scan, documents] = await Promise.all([db.select().from(settings).where(eq(settings.key, 'product_context')), getWebsiteScan(), getDocuments()])

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl text-ink">Product Context</h2>
        <p className="mt-1 max-w-3xl text-sm text-dim">
          What your company makes, who it is for, and what is built or still to come. Distill reads it to decide which news matters to you,
          to find signals, to answer in chat, and to say how you help in the newsletter.
        </p>
      </div>
      <div className="rounded-xl border border-edge bg-panel p-6">
        <p className="mb-4 text-sm text-dim">
          End a feature with <span className="font-medium text-ink">✓</span> if customers can use it today, or <span className="font-medium text-ink">✗</span> if it is planned.
          Only ✓ features can appear in the newsletter.
        </p>
        <ProductContextEditor
          initialValue={row?.value ?? ''}
          initialUpdatedAt={row?.updatedAt?.toISOString() ?? null}
          initialWebsite={scan.website}
          initialScan={scan.state}
          initialLinks={scan.links}
        />
      </div>
      <section id="documents" aria-labelledby="documents-title" className="scroll-mt-28 rounded-xl border border-edge bg-panel p-6">
        <h3 id="documents-title" className="text-sm font-semibold text-ink">Documents you already have</h3>
        <p className="mb-4 mt-1 max-w-3xl text-sm text-dim">
          One-pagers, prep sheets and answers your team has written. When a signal&apos;s next step calls for one, Distill links to it instead of asking you to write it again.
          It can&apos;t open these, so say what each one covers. Titles and links show to everyone who gets the Signals email.
        </p>
        <DocumentsEditor initial={documents} />
      </section>
    </div>
  )
}
