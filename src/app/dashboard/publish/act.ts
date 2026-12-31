import type { NoteState } from './note'

/** Changing the newsletter, shared by everything on its page. One thing at a time. */
export interface Act {
  busy: boolean
  /** Where something is happening now */
  doing: string | null
  note: NoteState | null
  /** at: where the person did it, which is where they are told how it went. noteAt: when that place is gone afterwards. body: may take work of its own, such as an upload. */
  run: (at: string, body: object | (() => Promise<object>), done: string, noteAt?: string) => Promise<boolean>
}

export const FIELD = 'rounded-lg border border-edge bg-canvas px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent'
export const PRIMARY = 'rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50'
export const SECONDARY = 'rounded-lg border border-edge px-4 py-2 text-sm font-medium text-dim hover:border-accent/40 hover:text-accent disabled:opacity-50'
/** Asks before deleting something. Takes its padding from where it is. */
export const DELETE = 'shrink-0 rounded-lg border border-edge text-sm font-medium text-dim hover:border-sig-high/40 hover:text-sig-high disabled:opacity-50'
/** Deletes it for good */
export const DANGER = 'rounded-lg bg-sig-high px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50'

export const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`
