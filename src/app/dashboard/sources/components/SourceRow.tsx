'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { FeedSource } from '@/lib/schema'
import { formatTimeAgo, healthBadge } from '../../components/format-utils'
import { useWorkspace } from '../../components/workspace-context'
import { categoryToStream, labelFromStreams, streamBadgeStyle } from '@/lib/stream-utils'
import { describeFeedError } from '@/lib/feed-errors'
import { describeTopics } from '@/lib/feed-topics'

type SourceRowFeed = FeedSource & { inputCount: number }

export function SourceRow({
  feed,
  onEdit,
}: {
  feed: SourceRowFeed
  onEdit: (feed: SourceRowFeed) => void
}) {
  const router = useRouter()
  const [toggling, setToggling] = useState(false)
  const [polling, setPolling] = useState(false)
  const [pollResult, setPollResult] = useState<string | null>(null)
  const [pollError, setPollError] = useState<string | null>(null)
  const [showConfirm, setShowConfirm] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')
  const [showErrorDetail, setShowErrorDetail] = useState(false)

  const health = healthBadge(feed)
  const problem = feed.lastError ? describeFeedError(feed.lastError, feed) : null
  const { streams } = useWorkspace()
  const stream = categoryToStream(streams, feed.category)

  async function handleToggle() {
    if (toggling) return
    setToggling(true)
    setError('')
    try {
      const res = await fetch(`/api/admin/feeds/${feed.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !feed.enabled }),
      })
      if (!res.ok) {
        const data = await res.json()
        setError(data.error || 'Toggle failed')
      } else {
        router.refresh()
      }
    } catch {
      setError('An error occurred')
    } finally {
      setToggling(false)
    }
  }

  async function handlePoll() {
    if (polling) return
    setPolling(true)
    setPollResult(null)
    setPollError(null)
    setError('')
    try {
      const res = await fetch(`/api/admin/feeds/${feed.id}/poll`, {
        method: 'POST',
      })
      const data = await res.json()
      if (res.ok) {
        setPollResult(`${data.newItems} new item${data.newItems === 1 ? '' : 's'}`)
        setTimeout(() => setPollResult(null), 4000)
        router.refresh()
      } else {
        setPollError(data.error || 'Poll failed')
        setTimeout(() => setPollError(null), 6000)
        router.refresh()
      }
    } catch {
      setPollError('An error occurred')
      setTimeout(() => setPollError(null), 6000)
    } finally {
      setPolling(false)
    }
  }

  async function handleDelete() {
    setDeleting(true)
    setError('')
    try {
      const res = await fetch(`/api/admin/feeds/${feed.id}`, {
        method: 'DELETE',
      })
      if (res.ok) {
        router.refresh()
      } else {
        const data = await res.json()
        setError(data.error || 'Delete failed')
        setShowConfirm(false)
      }
    } catch {
      setError('An error occurred')
      setShowConfirm(false)
    } finally {
      setDeleting(false)
    }
  }

  return (
    <li id={`feed-${feed.id}`} className="scroll-mt-24 py-3">
      <div className="flex items-start justify-between gap-3">
        {/* Left: info */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-ink truncate">{feed.name}</span>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${health.classes}`}>
              {health.label}
            </span>
            {feed.category && (
              <span className="rounded-full bg-panel-alt px-2 py-0.5 text-[10px] font-medium text-dim">
                {feed.category}
              </span>
            )}
            {stream && (
              <span className="rounded-full px-2 py-0.5 text-[10px] font-medium" style={streamBadgeStyle(streams, stream)}>
                {labelFromStreams(streams, stream)}
              </span>
            )}
          </div>
          <p className="mt-0.5 truncate text-xs text-muted">{feed.url}</p>
          {feed.topics && <p className="mt-0.5 line-clamp-2 text-xs text-dim">{describeTopics(feed.topics)}</p>}
          <div className="mt-1.5 flex items-center gap-3 text-xs text-muted">
            <span>{feed.lastPolledAt ? formatTimeAgo(feed.lastPolledAt) : 'Never polled'}</span>
            <span>&middot;</span>
            <span>{feed.inputCount} input{feed.inputCount === 1 ? '' : 's'}</span>
          </div>
          {problem && (
            <p className="mt-1 text-xs text-muted">
              <span className="text-sig-high">{problem.summary}</span> {problem.advice}
            </p>
          )}
          {feed.lastError && (
            <button
              onClick={() => setShowErrorDetail(!showErrorDetail)}
              className="mt-1 text-xs text-muted hover:underline"
            >
              {showErrorDetail ? 'Hide technical detail' : 'Show technical detail'}
            </button>
          )}
          {feed.lastError && showErrorDetail && (
            <p className="mt-1 break-all font-mono text-[11px] text-muted">{feed.lastError}</p>
          )}
          {pollResult && (
            <p className="mt-1 text-xs text-sig-low">{pollResult}</p>
          )}
          {pollError && (
            <p className="mt-1 text-xs text-sig-high">{pollError}</p>
          )}
          {error && (
            <p className="mt-1 text-xs text-sig-high">{error}</p>
          )}
        </div>

        {/* Right: controls */}
        <div className="flex shrink-0 items-center gap-2">
          {/* Toggle */}
          <button
            type="button"
            role="switch"
            aria-checked={feed.enabled}
            aria-label={`Check ${feed.name} every day`}
            title={feed.enabled ? 'On: checked every day. Click to turn off.' : 'Off. Click to turn on.'}
            onClick={handleToggle}
            disabled={toggling}
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
              feed.enabled ? 'bg-accent' : 'bg-edge'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                feed.enabled ? 'translate-x-4' : 'translate-x-0.5'
              }`}
            />
          </button>

          {/* Poll Now */}
          <button
            onClick={handlePoll}
            disabled={polling}
            className="rounded-lg border border-edge px-2.5 py-1 text-xs font-medium text-dim transition-colors hover:bg-panel-alt hover:text-ink disabled:opacity-50"
          >
            {polling ? (
              <span className="flex items-center gap-1">
                <svg className="h-3 w-3 animate-spin" viewBox="0 0 16 16" fill="none">
                  <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="2" strokeDasharray="28" strokeDashoffset="8" strokeLinecap="round" />
                </svg>
                Polling...
              </span>
            ) : (
              'Poll Now'
            )}
          </button>

          {/* Edit */}
          <button
            onClick={() => onEdit(feed)}
            className="rounded-lg p-1.5 text-muted transition-colors hover:bg-panel-alt hover:text-ink"
            title="Edit feed"
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
              <path d="M11.5 1.5l3 3-9 9H2.5v-3l9-9z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>

          {/* Delete */}
          {!showConfirm ? (
            <button
              onClick={() => setShowConfirm(true)}
              className="rounded-lg p-1.5 text-muted transition-colors hover:bg-panel-alt hover:text-sig-high"
              title="Remove feed"
            >
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                <path
                  d="M4 4l8 8M12 4l-8 8"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                onClick={handleDelete}
                disabled={deleting}
                className="rounded-lg bg-sig-high/10 px-2.5 py-1 text-xs font-medium text-sig-high transition-opacity hover:opacity-80 disabled:opacity-50"
              >
                {deleting ? 'Removing\u2026' : 'Remove'}
              </button>
              <button
                onClick={() => setShowConfirm(false)}
                className="rounded-lg border border-edge px-2.5 py-1 text-xs font-medium text-dim transition-colors hover:bg-panel-alt"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>
    </li>
  )
}
