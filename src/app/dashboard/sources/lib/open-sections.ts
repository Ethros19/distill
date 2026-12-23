/** Which sections of the Sources page this browser left open */
export const OPEN_COOKIE = 'sources_open'

export function parseOpen(value: string | undefined): string[] {
  return (value ?? '').split('.').filter((id) => /^[a-z-]{1,40}$/.test(id))
}
