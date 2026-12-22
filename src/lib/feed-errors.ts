/** Turns raw feed errors into what happened and what to do. Safe for client use. */

export type FeedErrorKind =
  | 'blocked'
  | 'gone'
  | 'busy'
  | 'site_down'
  | 'no_site'
  | 'certificate'
  | 'not_feed'
  | 'unknown'

export interface FeedErrorInfo {
  kind: FeedErrorKind
  /** What happened, in one line */
  summary: string
  /** What the user can do about it */
  advice: string
  /** Unlikely to recover without a new address: offer removal */
  dead: boolean
}

interface FeedHistory {
  /** Last successful poll */
  lastPolledAt: Date | string | null
  createdAt: Date | string
}

const DAY = 24 * 60 * 60 * 1000
/** A "temporary" error lasting this long isn't temporary */
const PERSISTENT_DAYS = 7
const DEAD_DAYS = 30

function classify(raw: string): FeedErrorKind {
  const status = Number(raw.match(/(?:status code|HTTP)\s*(\d{3})/i)?.[1])
  if (status === 401 || status === 402 || status === 403 || status === 451) return 'blocked'
  if (status === 404 || status === 410) return 'gone'
  if (status === 429) return 'busy'
  if (status >= 500) return 'site_down'
  if (/ENOTFOUND/i.test(raw)) return 'no_site'
  if (/certificate|CERT_|self.signed/i.test(raw)) return 'certificate'
  if (/time[d]?.?out|aborted|ECONN|ETIMEDOUT|EAI_AGAIN|fetch failed|socket hang up/i.test(raw)) return 'site_down'
  if (/not recognized as RSS|Non-whitespace before first tag|Unexpected close tag|Unable to parse XML|Invalid character|Attribute without value|Unclosed/i.test(raw)) {
    return 'not_feed'
  }
  return 'unknown'
}

export function describeFeedError(raw: string, history: FeedHistory): FeedErrorInfo {
  const days = Math.floor((Date.now() - new Date(history.lastPolledAt ?? history.createdAt).getTime()) / DAY)
  const since = history.lastPolledAt
    ? `It last worked ${days < 1 ? 'within the past day' : `${days} day${days === 1 ? '' : 's'} ago`}.`
    : 'It has never worked.'
  const persistent = days >= PERSISTENT_DAYS
  const longDead = days >= DEAD_DAYS

  let kind = classify(raw)
  // Refusing every request for a week is a block, not a rate limit
  if (kind === 'busy' && persistent) kind = 'blocked'

  switch (kind) {
    case 'blocked':
      return {
        kind,
        summary: "This site is refusing Distill's requests.",
        advice: `${since} The feed may be private, or the site may block automated readers. Nothing in Distill can override that. Look for another feed address from this publisher, or remove the source.`,
        dead: longDead,
      }
    case 'gone':
      return {
        kind,
        summary: 'This feed no longer exists at this address.',
        advice: `${since} Look for a new feed address on the site and edit the source, or remove it.`,
        dead: true,
      }
    case 'busy':
      return {
        kind,
        summary: 'The site asked Distill to slow down.',
        advice: `${since} No action needed: Distill tries again every day.`,
        dead: false,
      }
    case 'site_down':
      return {
        kind,
        summary: persistent ? "This site hasn't responded for over a week." : 'The site is down or too slow right now.',
        advice: persistent
          ? `${since} Open the address in your browser. If it doesn't load there either, remove the source.`
          : `${since} No action needed: Distill tries again every day.`,
        dead: longDead,
      }
    case 'no_site':
      return {
        kind,
        summary: "This web address doesn't exist.",
        advice: `${since} Check the address for typos and edit the source. If the site has closed, remove it.`,
        dead: true,
      }
    case 'certificate':
      return {
        kind,
        summary: "The site's security certificate is invalid.",
        advice: `${since} Only the site's owner can fix this. Remove the source if it stays broken.`,
        dead: longDead,
      }
    case 'not_feed':
      return {
        kind,
        summary: "This address doesn't return a readable feed.",
        advice: `${since} It may be an ordinary web page, or the feed may be malformed. Edit the source with the site's RSS or Atom address, or remove it.`,
        dead: true,
      }
    case 'unknown':
      return {
        kind,
        summary: 'Distill could not read this feed.',
        advice: `${since} Open the address in your browser to see if it still works. If not, edit or remove the source.`,
        dead: longDead,
      }
  }
}
