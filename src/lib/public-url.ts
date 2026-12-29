import { parse } from 'tldts'

/** For addresses from the AI or the web, so one can never point the server inward */
export function isPublicUrl(url: string): boolean {
  if (!/^https?:\/\//i.test(url)) return false
  const { isIp, isIcann, domain } = parse(url)
  return !isIp && Boolean(isIcann && domain)
}
