import { useLayoutEffect, type RefObject } from 'react'

/** While something fills the window, the page under it can't be scrolled or reached with the keyboard */
export function useFullWindow(on: boolean, fillingRef: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    if (!on || !fillingRef.current) return
    const under: HTMLElement[] = []
    for (let at = fillingRef.current; at !== document.body && at.parentElement; at = at.parentElement) {
      for (const other of at.parentElement.children) {
        if (other === at || !(other instanceof HTMLElement) || other.inert) continue
        other.toggleAttribute('inert', true)
        under.push(other)
      }
    }
    const page = document.documentElement
    const { overflow } = page.style
    page.style.overflow = 'hidden'
    return () => {
      for (const other of under) other.toggleAttribute('inert', false)
      page.style.overflow = overflow
    }
  }, [on, fillingRef])
}
