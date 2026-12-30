import { useState } from 'react'
import type { Act } from './act'
import type { NoteState } from './note'

const FAILED = 'Something went wrong. Try again.'

/** Asks the server to do something. Throws with a reason that can be shown. */
export async function post(url: string, body: object): Promise<Record<string, unknown>> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error ?? FAILED)
  return data
}

/** One thing at a time, with what came of it. refreshing: the page is catching up with the last one. */
export function useAct(send: (body: object) => Promise<unknown>, onDone: () => void, refreshing: boolean): Act {
  const [working, setWorking] = useState(false)
  const [doing, setDoing] = useState<string | null>(null)
  const [note, setNote] = useState<NoteState | null>(null)
  return {
    busy: working || refreshing,
    doing,
    note,
    async run(at, body, done, noteAt = at) {
      setWorking(true)
      setDoing(at)
      setNote(null)
      try {
        await send(typeof body === 'function' ? await body() : body)
        setNote({ at: noteAt, text: done })
        onDone()
        return true
      } catch (e) {
        setNote({ at, text: e instanceof Error ? e.message : FAILED, bad: true })
        return false
      } finally {
        setWorking(false)
      }
    },
  }
}
