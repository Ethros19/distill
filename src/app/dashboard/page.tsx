export const dynamic = 'force-dynamic'

import Link from 'next/link'
import { db } from '@/lib/db'
import { syntheses, signals, inputs } from '@/lib/schema'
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
  const [[latest], [{ value: unprocessedCount }], [{ value: synthesisCount }], setupStatus, websiteScan] = await Promise.all([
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
    getSetupStatus(),
    getWebsiteScan(),
  ])

  const highStrength = latest
    ? await db
        .select({ value: count() })
        .from(signals)
        .where(eq(signals.synthesisId, latest.id))
        .then(([r]) => r.value)
    : 0

  const [{ value: unsynthesizedCount }] = latest
    ? await db
        .select({ value: count() })
        .from(inputs)
        .where(and(eq(inputs.status, 'processed'), notInArray(inputs.source, WORK_SOURCES), gt(inputs.createdAt, latest.createdAt)))
    : [{ value: 0 }]

  const setupComplete = isSetupComplete(setupStatus)
  const lastSynthesisLabel = latest
    ? `Last synthesis: ${formatRelativeTime(latest.createdAt)}`
    : 'No synthesis yet'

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
          <h2 className="font-display text-3xl text-ink">Intelligence Overview</h2>
          <p className="mt-1 text-sm text-dim">
            What happened in your market, and what it means for you &middot; {lastSynthesisLabel}
          </p>
        </div>
      </div>

      {websiteScan.state?.proposal && (
        <Link
          href="/dashboard/settings#product-context"
          className="block rounded-xl border border-accent/40 bg-accent-wash px-5 py-3 text-sm text-ink hover:border-accent"
        >
          Your website says something new about your product.{' '}
          <span className="font-medium text-accent">Review the update &rarr;</span>
        </Link>
      )}

      {/* Hero: Synthesis Narrative */}
      <div className="animate-fade-up" style={{ animationDelay: setupComplete ? '60ms' : '140ms' }}>
        <SynthesisHeader
          synthesis={latest ?? null}
          synthesisCount={synthesisCount}
          unprocessedCount={unprocessedCount}
          unsynthesizedCount={unsynthesizedCount}
          brief={latest?.overview ? <OverviewBrief overview={latest.overview} synthesisId={latest.id} /> : undefined}
        />
      </div>

      {/* Intelligence sections */}
      <div className="animate-fade-up" style={{ animationDelay: setupComplete ? '120ms' : '200ms' }}>
        <DashboardIntelligence />
      </div>
    </div>
  )
}
