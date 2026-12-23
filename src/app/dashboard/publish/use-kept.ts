'use client'

import { useEffect, useState } from 'react'

/** Changes not saved yet, by form. Only ever filled in the browser, and gone when the page is reloaded. */
const unsaved = new Map<string, unknown>()

/** State that is still there after a look at another page. `saved` is what the server has. A new `key` is another form, so it starts again from there. */
export function useKept<T>(key: string, saved: T): [T, (value: T) => void] {
  const start = (): T => (unsaved.has(key) ? (unsaved.get(key) as T) : saved)
  const [held, setHeld] = useState(() => ({ key, value: start() }))
  const value = held.key === key ? held.value : start()
  const same = JSON.stringify(value) === JSON.stringify(saved)
  useEffect(() => {
    if (same) unsaved.delete(key)
    else unsaved.set(key, value)
  }, [key, value, same])
  return [value, (value) => setHeld({ key, value })]
}
