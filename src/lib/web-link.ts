const TRACKING = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', '_bhlid', 'ref', 'fbclid', 'gclid']

/** The same page without the parts that say where the reader came from, so it is recognised when it comes in twice */
export function stripTrackingParams(url: string): string {
  try {
    const u = new URL(url)
    for (const param of TRACKING) u.searchParams.delete(param)
    return u.toString()
  } catch {
    return url
  }
}

/** A tidied web address, or null when it isn't one. Only http(s), because it is shown as a link. */
export function webLink(value: string): string | null {
  const typed = value.trim()
  const url = /^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : `https://${typed}`
  if (!/^https?:\/\//i.test(url) || !URL.canParse(url) || !new URL(url).hostname.includes('.')) return null
  return stripTrackingParams(url)
}
