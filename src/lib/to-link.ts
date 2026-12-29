/** Web and email addresses. Anything else, such as javascript:, is not a link. */
export const isSafeLink = (href: string) => /^(?:https?:\/\/|mailto:)\S+$/i.test(href) && URL.canParse(href)

/** What someone typed as an address, as a link. Null when it can't be one. */
export function toLink(typed: string): string | null {
  const address = typed.trim()
  const href = /^(?:https?:\/\/|mailto:)/i.test(address) ? address : /^[^\s@/:]+@[^\s@/]+\.[^\s@/]+$/.test(address) ? `mailto:${address}` : `https://${address}`
  if (!isSafeLink(href)) return null
  return href.startsWith('mailto:') || /[^.]\.[^.]/.test(new URL(href).hostname) ? href : null
}
