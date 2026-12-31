import type { News, Short, Story } from './news'
import type { Paper } from './render'

/** One paper as it is kept: its parts, so that a person can change it before it goes out */

export interface Report extends Story {
  id: string
  /** Only printed while it leads */
  standfirst: string
  forUs: string
  /** Its picture is kept, but not printed */
  plain?: boolean
}

export interface Brief extends Short {
  id: string
}

export interface Issue extends Omit<Paper, 'news' | 'subjectOf' | 'edition'> {
  edition: { day: string; from: string; to: string; span: number }
  madeAt: string
  /** How often it was changed since */
  edits: number
  /** Who changed it last */
  by?: string
  /** When it was handed over for sending. From then on it can't be changed. */
  sentAt?: string
  /** When it reaches them */
  arrivesAt?: string
  /** Who has it, once it is handed over */
  got?: string[]
  /** Not every reader has it yet, so it can be sent again to the others */
  partly?: boolean
  /** A stream's name, by its id. '' is for news without one. */
  subjects: Record<string, string>
  /** In the order of the page: the first one leads, the second is also on the front */
  reports: Report[]
  briefs: Brief[]
  /** The ones a person left out. They keep their place, so they can be put back. */
  out: string[]
}

/** Another one after every change, so that nobody changes or sends a paper they haven't seen */
export const versionOf = ({ madeAt, edits }: Pick<Issue, 'madeAt' | 'edits'>) => `${madeAt}/${edits}`

/** Who gets it when it is sent now */
export const waitingFor = ({ got = [] }: Pick<Issue, 'got'>, readers: string[]) => readers.filter((r) => !got.includes(r))

export const reportsIn = ({ reports, out }: Pick<Issue, 'reports' | 'out'>) => reports.filter((r) => !out.includes(r.id))

/** Gives each article a name of its own, and a place in line */
export function fromNews({ lead, second, stories, also }: News): Pick<Issue, 'reports' | 'briefs'> {
  const all: (Story & { standfirst?: string; forUs?: string })[] = [...(lead ? [lead] : []), ...(second ? [second] : []), ...stories]
  return {
    reports: all.map((s, i) => ({ standfirst: '', forUs: '', ...s, id: `story-${i + 1}` })),
    briefs: also.map((a, i) => ({ ...a, id: `brief-${i + 1}` })),
  }
}

/** The page as it is laid out now: whatever is left moves up */
export function toPaper({ edition, subjects, reports, briefs, out, ...rest }: Issue): Paper {
  const [lead = null, second = null, ...stories] = reportsIn({ reports, out }).map((r) => (r.plain ? { ...r, picture: null } : r))
  return {
    ...rest,
    edition: { ...edition, from: new Date(edition.from), to: new Date(edition.to) },
    subjectOf: (stream) => subjects[stream ?? ''] ?? subjects[''],
    news: { lead, second, stories, also: briefs.filter((b) => !out.includes(b.id)) },
  }
}

export const PLACES = ['lead', 'front', 'inside'] as const
export type Place = (typeof PLACES)[number]

export const placeOf = (issue: Pick<Issue, 'reports' | 'out'>, id: string): Place => PLACES[Math.min(2, Math.max(0, reportsIn(issue).findIndex((r) => r.id === id)))]

/** Moves a report. The one it takes the place of moves down by one, and so on. */
export function place<T extends Pick<Issue, 'reports' | 'out'>>(issue: T, id: string, to: Place): T {
  const shown = reportsIn(issue)
  const report = shown.find((r) => r.id === id)
  if (!report || placeOf(issue, id) === to) return issue
  const next = shown.filter((r) => r !== report)[PLACES.indexOf(to)]
  // In front of the one that is there now, so that the ones left out keep their place too
  const reports = issue.reports.filter((r) => r !== report)
  reports.splice(next ? reports.indexOf(next) : reports.length, 0, report)
  return { ...issue, reports }
}

export const takeOut = <T extends Pick<Issue, 'out'>>(issue: T, id: string, out: boolean): T => ({ ...issue, out: out ? [...new Set([...issue.out, id])] : issue.out.filter((o) => o !== id) })

/** Text as it is typed, with an empty line between paragraphs */
export const toText = (paragraphs: string[]) => paragraphs.join('\n\n')
export const toParagraphs = (text: string) => text.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean)
