'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import type { FeedSource } from '@/lib/schema'
import type { FeedTopics } from '@/lib/feed-topics'
import { useWorkspace } from '../../components/workspace-context'
import { TopicPicker } from './TopicPicker'

export function FeedFormModal({
  mode,
  feed,
  open,
  onClose,
}: {
  mode: 'add' | 'edit'
  feed?: FeedSource
  open: boolean
  onClose: () => void
}) {
  const router = useRouter()
  const { streams } = useWorkspace()
  const dialogRef = useRef<HTMLDialogElement>(null)

  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  const [category, setCategory] = useState('')
  const [topics, setTopics] = useState<FeedTopics | null>(null)
  const [loading, setLoading] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})

  // Populate fields when opening in edit mode
  const [prevDeps, setPrevDeps] = useState<[boolean, typeof mode, typeof feed]>([open, mode, feed])
  if (open !== prevDeps[0] || mode !== prevDeps[1] || feed !== prevDeps[2]) {
    setPrevDeps([open, mode, feed])
    if (open && mode === 'edit' && feed) {
      setUrl(feed.url)
      setName(feed.name)
      setCategory(feed.category ?? '')
      setTopics(feed.topics)
      setErrors({})
    } else if (open && mode === 'add') {
      setUrl('')
      setName('')
      setCategory('')
      setTopics(null)
      setErrors({})
    }
  }

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open) {
      dialog.showModal()
    } else {
      dialog.close()
    }
  }, [open])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    function handleClose() {
      onClose()
    }
    dialog.addEventListener('close', handleClose)
    return () => dialog.removeEventListener('close', handleClose)
  }, [onClose])

  function handleBackdropClick(e: React.MouseEvent) {
    if (e.target === dialogRef.current) onClose()
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setErrors({})
    setLoading(true)

    try {
      if (mode === 'add') {
        const res = await fetch('/api/admin/feeds', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: url.trim(),
            name: name.trim(),
            category: category.trim() || undefined,
            topics,
          }),
        })

        if (res.ok) {
          onClose()
          router.refresh()
        } else if (res.status === 409) {
          setErrors({ url: 'A feed source with this URL already exists' })
        } else {
          const data = await res.json()
          setErrors({ form: data.error || 'Failed to create feed' })
        }
      } else if (mode === 'edit' && feed) {
        const changes: Record<string, unknown> = {}
        if (url.trim() !== feed.url) changes.url = url.trim()
        if (name.trim() !== feed.name) changes.name = name.trim()
        const newCat = category.trim() || null
        if (newCat !== feed.category) changes.category = newCat
        if (JSON.stringify(topics) !== JSON.stringify(feed.topics)) changes.topics = topics

        if (Object.keys(changes).length === 0) {
          onClose()
          return
        }

        const res = await fetch(`/api/admin/feeds/${feed.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(changes),
        })

        if (res.ok) {
          onClose()
          router.refresh()
        } else if (res.status === 409) {
          setErrors({ url: 'A feed source with this URL already exists' })
        } else {
          const data = await res.json()
          setErrors({ form: data.error || 'Failed to update feed' })
        }
      }
    } catch {
      setErrors({ form: 'An error occurred' })
    } finally {
      setLoading(false)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onClick={handleBackdropClick}
      className="m-auto w-full max-w-lg rounded-xl border border-edge bg-panel p-0 shadow-2xl backdrop:bg-black/50 backdrop:backdrop-blur-sm"
    >
      <form onSubmit={handleSubmit} className="p-6">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg text-ink">
            {mode === 'add' ? 'Add Feed Source' : 'Edit Feed Source'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted transition-colors hover:bg-panel-alt hover:text-ink"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path
                d="M4 4l8 8M12 4l-8 8"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <div>
            <label htmlFor="feed-url" className="block text-xs text-dim">
              URL
            </label>
            <input
              id="feed-url"
              type="text"
              required
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://example.com/feed.xml"
              className="mt-1 block w-full rounded-lg border border-edge bg-canvas px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
            />
            {errors.url && (
              <p className="mt-1 text-sm text-sig-high">{errors.url}</p>
            )}
          </div>

          <div>
            <label htmlFor="feed-name" className="block text-xs text-dim">
              Name
            </label>
            <input
              id="feed-name"
              type="text"
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Feed name"
              className="mt-1 block w-full rounded-lg border border-edge bg-canvas px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
            />
          </div>

          <div>
            <label htmlFor="feed-category" className="block text-xs text-dim">
              Category (optional)
            </label>
            <input
              id="feed-category"
              type="text"
              maxLength={50}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              list="feed-categories"
              placeholder="Pick one, or leave empty to let the AI choose a stream"
              className="mt-1 block w-full rounded-lg border border-edge bg-canvas px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
            />
            <datalist id="feed-categories">
              {streams.flatMap((s) => (s.categories ?? []).map((c) => <option key={`${s.id}:${c}`} value={c}>{s.label}</option>))}
            </datalist>
          </div>

          {open && <TopicPicker key={feed?.id ?? 'new'} url={url.trim()} value={topics} onChange={setTopics} />}
        </div>

        {errors.form && (
          <p className="mt-3 text-sm text-sig-high">{errors.form}</p>
        )}

        <div className="mt-5 flex items-center gap-3">
          <button
            type="submit"
            disabled={loading || !url.trim() || !name.trim() || topics?.names.length === 0}
            className="rounded-lg bg-ink px-4 py-2 text-sm font-medium text-canvas transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {loading
              ? (mode === 'add' ? 'Creating\u2026' : 'Saving\u2026')
              : (mode === 'add' ? 'Add Feed' : 'Save Changes')}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-edge px-4 py-2 text-sm font-medium text-dim transition-colors hover:bg-panel-alt hover:text-ink"
          >
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  )
}
