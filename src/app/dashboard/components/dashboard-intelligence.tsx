import { Suspense } from 'react'
import { MetricCardsSection } from './metric-cards-section'
import { StreamDistributionSection } from './stream-distribution-section'
import { ThemeHeatmapSection } from './theme-heatmap-section'

function CardSkeleton() {
  return (
    <div className="h-80 animate-pulse rounded-xl border border-edge bg-panel" />
  )
}

function MetricSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {Array.from({ length: 4 }).map((_, i) => (
        <div
          key={i}
          className="h-16 animate-pulse rounded-xl border border-edge bg-panel"
        />
      ))}
    </div>
  )
}

export function DashboardIntelligence() {
  return (
    <section className="space-y-5">
      {/* Theme Landscape */}
      <Suspense fallback={<CardSkeleton />}>
        <ThemeHeatmapSection />
      </Suspense>

      {/* Context metrics (small cards) */}
      <Suspense fallback={<MetricSkeleton />}>
        <MetricCardsSection />
      </Suspense>
    </section>
  )
}
