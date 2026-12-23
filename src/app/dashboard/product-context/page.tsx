export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { eq } from 'drizzle-orm'
import { redirect } from 'next/navigation'
import { getCurrentAccess } from '@/lib/current-access'
import { db } from '@/lib/db'
import { hasRole } from '@/lib/permissions'
import { settings } from '@/lib/schema'
import { getWebsiteScan } from '@/lib/website-scan'
import { ProductContextEditor } from './product-context-editor'

export const metadata: Metadata = { title: 'Product Context | Distill' }

export default async function ProductContextPage() {
  const access = await getCurrentAccess()
  if (!access || !hasRole(access.role, 'contentAdmin')) redirect('/dashboard')
  const [[row], scan] = await Promise.all([db.select().from(settings).where(eq(settings.key, 'product_context')), getWebsiteScan()])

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
    </div>
  )
}
