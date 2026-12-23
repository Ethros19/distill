'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ROLE_INFO, type Role } from '@/lib/permissions'
import { clearChat } from '../chat/lib/chat-store'
import { Avatar, HeadshotButtons } from './headshot'

/** Who is signed in, their photo and Signals email switch, and signing out */
export function AccountMenu({ name, email, role, photo, weeklyEmail }: { name: string; email: string; role: Role; photo: string | null; weeklyEmail: boolean }) {
  const router = useRouter()
  const ref = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [subscribed, setSubscribed] = useState(weeklyEmail)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    const onClick = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  async function toggle(next: boolean) {
    setSaving(true)
    setError('')
    setSubscribed(next)
    try {
      const res = await fetch('/api/me/weekly-email', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscribed: next }),
      })
      if (!res.ok) throw new Error()
      router.refresh()
    } catch {
      setSubscribed(!next)
      setError("Couldn't save that. Try again.")
    } finally {
      setSaving(false)
    }
  }

  async function savePhoto(next: string | null) {
    const res = await fetch('/api/me/photo', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ photo: next }) })
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Your photo wasn't saved. Try again.")
    router.refresh()
  }

  async function signOut() {
    await fetch('/api/auth/sign-out', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    clearChat()
    router.push('/login')
  }

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen(!open)}
        aria-label="Your account"
        aria-expanded={open}
        className="ml-1 rounded-full hover:opacity-80"
      >
        <Avatar photo={photo} name={name || email} className="h-7 w-7 text-xs" />
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1 w-64 rounded-lg border border-edge bg-panel py-1 shadow-lg">
          <div className="border-b border-edge-dim px-3 py-2">
            {name && name !== email && <p className="truncate text-sm font-medium text-ink">{name}</p>}
            <p className="truncate text-xs text-dim">{email}</p>
            <p className="mt-0.5 text-xs text-muted">{ROLE_INFO[role].label}</p>
          </div>
          <div className="flex items-center gap-3 border-b border-edge-dim px-3 py-2">
            <Avatar photo={photo} name={name || email} className="h-10 w-10 text-sm" />
            <div className="min-w-0">
              <HeadshotButtons photo={photo} save={savePhoto} />
              <p className="text-xs text-muted">Readers see it beside anything you write in the newsletter.</p>
            </div>
          </div>
          <label className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-sm text-dim hover:bg-panel-alt">
            Weekly Signals email
            <input
              type="checkbox"
              checked={subscribed}
              disabled={saving}
              onChange={(e) => void toggle(e.target.checked)}
              className="accent-[var(--accent)]"
            />
          </label>
          {error && <p role="alert" className="px-3 pb-2 text-xs text-sig-high">{error}</p>}
          <button onClick={signOut} className="w-full border-t border-edge-dim px-3 py-2 text-left text-sm text-dim hover:bg-panel-alt hover:text-ink">
            Sign out
          </button>
        </div>
      )}
    </div>
  )
}
