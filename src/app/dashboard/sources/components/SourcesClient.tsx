'use client'

import { useState, useMemo } from 'react'
import type { FeedSource } from '@/lib/schema'
import { SourceRow } from './SourceRow'
import { SourcesToolbar } from './SourcesToolbar'
import { FeedFormModal } from './FeedFormModal'

type FeedWithCount = FeedSource & { inputCount: number }

export function SourcesClient({ feeds, activeStreamCount }: { feeds: FeedWithCount[]; activeStreamCount: number }) {
  const [modalOpen, setModalOpen] = useState(false)
  const [modalMode, setModalMode] = useState<'add' | 'edit'>('add')
  const [editFeed, setEditFeed] = useState<FeedSource | undefined>(undefined)

  const healthCounts = useMemo(() => {
    let healthy = 0, errored = 0, disabled = 0
    for (const f of feeds) {
      if (f.lastError) errored++
      else if (!f.enabled) disabled++
      else if (f.lastPolledAt) healthy++
    }
    return { healthy, errored, disabled }
  }, [feeds])

  function handleAdd() {
    setModalMode('add')
    setEditFeed(undefined)
    setModalOpen(true)
  }

  function handleEdit(feed: FeedWithCount) {
    setModalMode('edit')
    setEditFeed(feed)
    setModalOpen(true)
  }

  return (
    <>
      {/* Section header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-3">
          <span className="text-sm text-muted">
            {feeds.length} {feeds.length === 1 ? 'feed' : 'feeds'} &middot; {activeStreamCount}{' '}
            {activeStreamCount === 1 ? 'stream' : 'streams'} with active coverage
          </span>
          <div className="flex items-center gap-2 text-xs">
            {healthCounts.healthy > 0 && (
              <span className="flex items-center gap-1 text-sig-low">
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-sig-low" />
                {healthCounts.healthy} healthy
              </span>
            )}
            {healthCounts.errored > 0 && (
              <span className="flex items-center gap-1 text-sig-high">
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-sig-high" />
                {healthCounts.errored} errored
              </span>
            )}
            {healthCounts.disabled > 0 && (
              <span className="flex items-center gap-1 text-muted">
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-muted" />
                {healthCounts.disabled} disabled
              </span>
            )}
          </div>
        </div>
        <SourcesToolbar feedCount={feeds.length} onAddClick={handleAdd} />
      </div>

      {/* Feed list */}
      {feeds.length > 0 ? (
        <div className="rounded-xl border border-edge bg-panel p-5">
          <ul className="divide-y divide-edge-dim">
            {feeds.map((feed, i) => (
              <div
                key={feed.id}
                className="animate-fade-up"
                style={{ animationDelay: `${i * 80}ms` }}
              >
                <SourceRow feed={feed} onEdit={handleEdit} />
              </div>
            ))}
          </ul>
        </div>
      ) : (
        <div className="py-12 text-center">
          <p className="text-sm italic text-muted">
            No feed sources configured. Add a source or load recommended feeds to get started.
          </p>
        </div>
      )}

      <FeedFormModal
        mode={modalMode}
        feed={editFeed}
        open={modalOpen}
        onClose={() => setModalOpen(false)}
      />
    </>
  )
}
