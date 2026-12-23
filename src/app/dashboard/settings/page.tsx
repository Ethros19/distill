export const dynamic = 'force-dynamic'

import { db } from '@/lib/db'
import { settings } from '@/lib/schema'
import { eq, inArray } from 'drizzle-orm'
import { getStreams } from '@/lib/stream-config'
import { getWebsiteScan } from '@/lib/website-scan'
import { ProductContextEditor } from './product-context-editor'
import { StreamEditor } from './stream-editor'
import { BrandingEditor } from './branding-editor'
import { WordingEditor } from './wording-editor'
import { getWording } from '@/lib/wording-settings'
import Link from 'next/link'

export default async function SettingsPage() {
  const [brandingRows, [row], streams, scan, wording] = await Promise.all([
    db.select().from(settings).where(inArray(settings.key, ['company_name', 'company_logo_url'])),
    db.select().from(settings).where(eq(settings.key, 'product_context')),
    getStreams(),
    getWebsiteScan(),
    getWording(),
  ])
  const brandingMap = Object.fromEntries(brandingRows.map((r) => [r.key, r.value]))

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-xl text-ink">Settings</h2>
        <Link
          href="/dashboard"
          className="text-xs font-medium text-accent transition-colors hover:text-ink"
        >
          &larr; Back to dashboard
        </Link>
      </div>

      <div className="rounded-xl border border-edge bg-panel p-6">
        <h3 className="text-sm font-medium uppercase tracking-wider text-dim">
          Branding
        </h3>
        <p className="mt-1 text-xs text-muted">
          Set your company name and logo. This replaces the default Distill branding in the header.
        </p>
        <div className="mt-4">
          <BrandingEditor
            initialName={brandingMap.company_name ?? ''}
            initialLogoUrl={brandingMap.company_logo_url ?? ''}
          />
        </div>
      </div>

      <div id="wording" className="scroll-mt-28 rounded-xl border border-edge bg-panel p-6">
        <h3 className="text-sm font-medium uppercase tracking-wider text-dim">
          Words and spelling
        </h3>
        <p className="mt-1 text-xs text-muted">
          Used in everything Distill writes for you: the overview, radar, chat, newsletter and LinkedIn posts.
          It changes how words are written, not what Distill finds or concludes.
        </p>
        <div className="mt-4">
          <WordingEditor initial={wording} />
        </div>
      </div>

      <div className="rounded-xl border border-edge bg-panel p-6">
        <h3 className="text-sm font-medium uppercase tracking-wider text-dim">
          Intelligence Streams
        </h3>
        <p className="mt-1 text-xs text-muted">
          Define your domain streams. Each stream represents a category of intelligence
          that Distill tracks and synthesizes. The AI uses stream descriptions to classify incoming content.{' '}
          <Link href="/dashboard/setup" className="text-accent hover:text-ink">
            Get suggestions for your company
          </Link>
        </p>
        <div className="mt-4">
          <StreamEditor initialStreams={streams} />
        </div>
      </div>

      <div id="product-context" className="scroll-mt-28 rounded-xl border border-edge bg-panel p-6">
        <h3 className="text-sm font-medium uppercase tracking-wider text-dim">
          Product Context
        </h3>
        <p className="mt-1 text-xs text-muted">
          What your company makes, and what is built or still to come. Distill uses it to judge which
          news matters to you, and the newsletter says how you help where a feature marked ✓ answers a story.
          Features marked ✗ are never published. Keep it in step with your website, or edit it by hand.
        </p>
        <div className="mt-4">
          <ProductContextEditor
            initialValue={row?.value ?? ''}
            initialUpdatedAt={row?.updatedAt?.toISOString() ?? null}
            initialWebsite={scan.website}
            initialScan={scan.state}
          />
        </div>
      </div>
    </div>
  )
}
