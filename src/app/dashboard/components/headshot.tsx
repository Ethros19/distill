'use client'

import { useState } from 'react'
import { squarePhoto } from './square-photo'

export function Avatar({ photo, name, className }: { photo: string | null; name: string; className: string }) {
  return photo ? (
    // eslint-disable-next-line @next/next/no-img-element -- already small, and the address never changes
    <img src={`/headshot/${photo}`} alt="" className={`shrink-0 rounded-full object-cover ${className}`} />
  ) : (
    <span aria-hidden="true" className={`flex shrink-0 items-center justify-center rounded-full bg-accent-wash font-medium uppercase text-accent ${className}`}>{name.charAt(0)}</span>
  )
}

const LINK = 'cursor-pointer text-accent hover:text-ink focus-within:underline'

/** Add, change or remove a headshot. It is saved straight away. In a list, `person` says whose it is. */
export function HeadshotButtons({ photo, person, disabled, save }: { photo: string | null; person?: string; disabled?: boolean; save: (photo: string | null) => Promise<void> }) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function run(photo: () => Promise<string | null>) {
    setSaving(true)
    setError('')
    try {
      await save(await photo())
    } catch (e) {
      setError(e instanceof Error ? e.message : "The photo wasn't saved. Try again.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <div className={`flex flex-wrap items-center gap-x-4 ${person ? 'text-xs' : 'text-sm'}`}>
        <label className={`${LINK} py-1 ${saving || disabled ? 'opacity-50' : ''}`}>
          {saving ? 'Saving\u2026' : photo ? 'Change photo' : 'Add a photo'}
          <input
            type="file"
            aria-label={person && `${photo ? 'Change' : 'Add a'} photo for ${person}`}
            accept="image/png,image/jpeg"
            disabled={saving || disabled}
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void run(() => squarePhoto(file))
            }}
          />
        </label>
        {photo && !saving && (
          <button type="button" aria-label={person && `Remove photo of ${person}`} disabled={disabled} onClick={() => run(async () => null)} className="py-1 text-muted hover:text-sig-high disabled:opacity-50">
            {person ? 'Remove photo' : 'Remove'}
          </button>
        )}
      </div>
      {error && <p role="alert" className="text-xs text-sig-high">{error}</p>}
    </div>
  )
}
