import Link from 'next/link'
import { getStreams } from '@/lib/stream-config'
import { labelFromStreams } from '@/lib/stream-utils'
import type { StreamIntelligenceData, TrendDirection } from '../lib/types'
import { StreamVolumeChart } from './stream-volume-chart'
import { StreamThemeList } from './stream-theme-list'
import { StreamArticleCard } from './stream-article-card'

function TrendIndicator({ trend }: { trend?: TrendDirection }) {
  if (!trend || trend === 'stable') {
    return <span className="text-muted">&rarr;</span>
  }
  if (trend === 'rising') {
    return <span className="text-sig-low">&uarr;</span>
  }
  return <span className="text-sig-high">&darr;</span>
}

export async function StreamIntelligenceGrid({
  data,
}: {
  data: StreamIntelligenceData
}) {
  const streams = await getStreams()

  // Prepare volume chart data with human-readable labels
  const volumeChartData = data.volume.map((v) => ({
    stream: v.stream,
    label: labelFromStreams(streams, v.stream),
    count: v.count,
  }))

  return (
    <div className="space-y-8">
      <h2 className="font-display text-lg italic text-dim">
        Volume &amp; Trends
      </h2>

      {/* Volume bar chart across all streams */}
      <div className="rounded-xl border border-edge bg-panel p-5">
        <h3 className="mb-4 text-sm font-medium text-dim">
          Volume by Stream (30 days)
        </h3>
        <StreamVolumeChart data={volumeChartData} />
      </div>

      {/* Per-stream cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {data.volume.map(({ stream }) => {
          const label = labelFromStreams(streams, stream)
          const volume = data.volume.find((v) => v.stream === stream)
          const themes = data.themes.filter((t) => t.stream === stream)
          const maxFreq = themes.reduce(
            (max, t) => Math.max(max, t.freq),
            0,
          )
          const topArticle = data.articles.find(
            (a) => a.stream === stream && a.summary,
          )

          return (
            <div
              key={stream}
              className="group relative rounded-xl border border-edge bg-panel p-5 transition-colors hover:border-accent/40"
            >
              <div className="mb-3 flex items-baseline justify-between">
                <h3 className="text-sm font-medium text-ink group-hover:text-accent">
                  {/* Covers the whole card. The article's own link sits above it. */}
                  <Link href={`/dashboard/streams/${stream}`} className="after:absolute after:inset-0 after:rounded-xl">
                    {label}
                  </Link>
                </h3>
                <span className="inline-flex items-center gap-1 font-mono text-xs text-dim">
                  <TrendIndicator trend={volume?.trend} />
                  {volume?.count ?? 0} inputs
                </span>
              </div>

              {themes.length > 0 ? (
                <StreamThemeList themes={themes} maxFreq={maxFreq} />
              ) : (
                <p className="py-4 text-center text-xs italic text-muted">
                  No data yet
                </p>
              )}

              {topArticle &&
                topArticle.summary &&
                topArticle.urgency != null && (
                  <div className="mt-3">
                    <StreamArticleCard
                      article={{
                        id: topArticle.id,
                        summary: topArticle.summary,
                        urgency: topArticle.urgency,
                        createdAt: topArticle.createdAt.toISOString(),
                        feedUrl: topArticle.feedUrl,
                      }}
                    />
                  </div>
                )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
