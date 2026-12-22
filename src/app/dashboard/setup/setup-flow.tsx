'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { StreamConfig } from '@/lib/stream-utils'
import { Can } from '../components/can'
import { ApiKeyForm } from '../integrations/api-key-form'
import { StreamEditor } from '../settings/stream-editor'
import { SuggestedSources } from '../sources/components/SuggestedSources'

function Step({ number, title, blurb, children }: { number: number; title: string; blurb: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-edge bg-panel p-6" aria-labelledby={`setup-step-${number}`}>
      <h3 id={`setup-step-${number}`} className="text-sm font-medium text-ink">
        {number}. {title}
      </h3>
      <p className="mt-1 text-xs text-muted">{blurb}</p>
      <div className="mt-4">{children}</div>
    </section>
  )
}

const FIELD =
  'w-full rounded-lg border border-edge bg-canvas px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent'

async function send(url: string, method: string, body: unknown) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error)
  return data
}

export function SetupFlow({
  aiProvider,
  aiReady,
  initialName,
  initialDescription,
  savedStreams,
  inputCount,
}: {
  aiProvider: string
  aiReady: boolean
  initialName: string
  initialDescription: string
  /** Null until this workspace has saved its own */
  savedStreams: StreamConfig[] | null
  inputCount: number
}) {
  const router = useRouter()
  const [name, setName] = useState(initialName)
  const [description, setDescription] = useState(initialDescription)
  const [draft, setDraft] = useState<{ streams: StreamConfig[]; version: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [streamsSaved, setStreamsSaved] = useState(savedStreams !== null)

  async function suggest(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await send('/api/settings/branding', 'PUT', { companyName: name.trim() })
      await send('/api/settings/product-context', 'PUT', { productContext: description.trim() })
      const { streams } = await send('/api/setup/streams', 'POST', { companyName: name, description })
      setDraft((prev) => ({ streams, version: (prev?.version ?? 0) + 1 }))
    } catch (e) {
      setError((e instanceof Error && e.message) || "Couldn't suggest streams. Try again.")
    } finally {
      setBusy(false)
    }
  }

  const shown = draft?.streams ?? savedStreams

  return (
    <div className="space-y-4">
      {!aiReady && (
        <Can
          role="accountAdmin"
          fallback={<p className="text-sm text-dim">No AI provider is connected yet. Ask an Account Admin to add one on the Integrations page.</p>}
        >
          <div className="space-y-2">
            <p className="text-sm text-dim">
              First, connect an AI provider with your own key. It is stored encrypted, and you pay the provider directly.
            </p>
            <ApiKeyForm envProvider={aiProvider} onSaved={() => router.refresh()} />
          </div>
        </Can>
      )}

      <Step
        number={1}
        title="Describe your company"
        blurb="Distill uses this to choose what to watch and to explain what news means for you. You can change it later in Settings."
      >
        <form onSubmit={suggest} className="space-y-3">
          <div>
            <label htmlFor="setup-name" className="mb-1 block text-xs font-medium text-dim">
              Company name
            </label>
            <input id="setup-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} className={FIELD} />
          </div>
          <div>
            <label htmlFor="setup-description" className="mb-1 block text-xs font-medium text-dim">
              What you make, who buys it, and who you compete with
            </label>
            <textarea
              id="setup-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={7}
              className={FIELD}
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={busy || !aiReady || description.trim().length < 20}
              className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
            >
              {busy ? 'Working out your streams\u2026' : shown ? 'Save and suggest new streams' : 'Save and suggest streams'}
            </button>
            {error && (
              <span role="alert" className="text-xs text-sig-high">
                {error}
              </span>
            )}
          </div>
        </form>
      </Step>

      <Step
        number={2}
        title="Choose your streams"
        blurb="Streams are the areas Distill watches. Open one to edit it, or add your own. Nothing changes until you save."
      >
        {shown ? (
          <>
            {draft && inputCount > 0 && (
              <p className="mb-3 rounded-lg bg-panel-alt px-3 py-2 text-xs text-dim">
                You already have {inputCount.toLocaleString()} inputs. Saving these replaces your current streams, and inputs in a
                stream you drop stop appearing on the Radar and Streams pages.
              </p>
            )}
            <StreamEditor
              key={draft?.version ?? 0}
              initialStreams={shown}
              unsaved={draft !== null}
              onSaved={() => {
                setStreamsSaved(true)
                router.refresh()
              }}
            />
          </>
        ) : (
          <p className="text-xs text-muted">Describe your company above and Distill will suggest some.</p>
        )}
      </Step>

      <Step
        number={3}
        title="Find sources"
        blurb="Distill looks for publications that fit your streams and checks each one works. Add the ones you want."
      >
        {streamsSaved ? <SuggestedSources /> : <p className="text-xs text-muted">Save your streams first.</p>}
      </Step>

      <div className="flex justify-end">
        <Link href="/dashboard" className="rounded-lg bg-ink px-4 py-2 text-sm font-medium text-canvas hover:opacity-90">
          Go to dashboard
        </Link>
      </div>
    </div>
  )
}
