export const dynamic = 'force-dynamic'

import Link from 'next/link'
import { db } from '@/lib/db'
import { syntheses, inputs } from '@/lib/schema'
import { eq, desc, and, gt, count, notInArray, sql } from 'drizzle-orm'
import { WORK_SOURCES } from '@/lib/source-roles'
import { getWebsiteScan } from '@/lib/website-scan'
import { getEmailConfig } from '@/lib/integration-config'
import { DashboardIntelligence } from './components/dashboard-intelligence'
import { Can } from './components/can'
import { SetupChecklist, getSetupStatus, isSetupComplete } from './components/setup-checklist'
import { OverviewBrief } from './components/overview-brief'
import { SynthesisHeader } from './components/synthesis-header'
import { formatRelativeTime } from './components/synthesis-header'

export default async function DashboardPage() {
  const [[latest], [{ value: unprocessedCount }], [{ value: synthesisCount }], [{ value: unsynthesizedCount }], setupStatus, websiteScan] = await Promise.all([
    db
      .select()
      .from(syntheses)
      .orderBy(desc(syntheses.createdAt))
      .limit(1),
    db
      .select({ value: count() })
      .from(inputs)
      .where(eq(inputs.status, 'unprocessed')),
    db
      .select({ value: count() })
      .from(syntheses),
    // None when there is no synthesis yet
    db
      .select({ value: count() })
      .from(inputs)
      .where(
        and(
          eq(inputs.status, 'processed'),
          notInArray(inputs.source, WORK_SOURCES),
          gt(inputs.createdAt, sql`(select max(${syntheses.createdAt}) from ${syntheses})`),
        ),
      ),
    getSetupStatus(),
    getWebsiteScan(),
  ])

  const setupComplete = isSetupComplete(setupStatus)
  const lastSynthesisLabel = latest
    ? `Last synthesis: ${formatRelativeTime(latest.createdAt)}`
    : 'No synthesis yet'
  const { state, links } = websiteScan
  const productNews = state?.proposal?.text
    ? { text: 'Your website says something new about your product.', action: 'Review the update' }
    : links.some((l) => l.gone)
      ? { text: 'A page your newsletter links to has moved or gone.', action: 'Fix the link' }
      : state?.proposal
        ? { text: 'Your website has pages your newsletter could link to.', action: 'Review them' }
        : null

  return (
    <div className="space-y-6">
      {!setupComplete && (
        <div className="animate-fade-up">
          <Can role="contentAdmin">
            <SetupChecklist status={setupStatus} intakeAddress={(await getEmailConfig()).intakeAddress} />
          </Can>
        </div>
      )}

      {/* Page title */}
      <div className="animate-fade-up flex items-end justify-between" style={{ animationDelay: setupComplete ? '0ms' : '80ms' }}>
        <div>
          <h2 className="font-display text-3xl text-ink">Distillation</h2>
          <p className="mt-1 text-sm text-dim">
            What happened in your market, and what it means for you &middot; {lastSynthesisLabel}
          </p>
        </div>
      </div>

      {productNews && (
        <Link
          href="/dashboard/product-context"
          className="block rounded-xl border border-accent/40 bg-accent-wash px-5 py-3 text-sm text-ink hover:border-accent"
        >
          {productNews.text}{' '}
          <span className="font-medium text-accent">{productNews.action} &rarr;</span>
        </Link>
      )}

      {/* Hero: Synthesis Narrative */}
      <div className="animate-fade-up" style={{ animationDelay: setupComplete ? '60ms' : '140ms' }}>
        <SynthesisHeader
          synthesis={latest ?? null}
          synthesisCount={synthesisCount}
          unprocessedCount={unprocessedCount}
          unsynthesizedCount={unsynthesizedCount}
          lead={latest?.overview?.bottomLine}
        />
      </div>

      {latest?.overview?.bottomLine && <OverviewBrief overview={latest.overview} synthesisId={latest.id} />}

      {/* Intelligence sections */}
      <div className="animate-fade-up" style={{ animationDelay: setupComplete ? '120ms' : '200ms' }}>
        <DashboardIntelligence />
      </div>
    </div>
  )
}
