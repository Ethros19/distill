import type { News, Short, Story } from './news'
import type { TeamNote } from './notes'
import type { Paper } from './render'

/** One paper as it is kept: its parts, so that a person can change it before it goes out */

export interface Report extends Story {
  id: string
  /** Only printed while it leads */
  standfirst: string
  forUs: string
  /** Written by a person here, so it has no source */
  own?: boolean
  /** Its picture is kept, but not printed */
  plain?: boolean
}

export interface Brief extends Short {
  id: string
}

export interface Note extends TeamNote {
  id: string
}

export interface Issue extends Omit<Paper, 'news' | 'notes' | 'subjectOf' | 'edition' | 'number'> {
  edition: { day: string; from: string; to: string; span: number }
  /** The next one's until this is sent. It counts up only then. */
  number: number
  madeAt: string
  /** How often it was changed since */
  edits: number
  /** Who changed it last */
  by?: string
  /** When it was handed over for sending. From then on it can't be changed. */
  sentAt?: string
  /** Set only while it is being handed over */
  sendingAt?: string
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
  /** What people told the team. A paper from before there were any has none. */
  notes?: Note[]
  /** The ones a person left out. They keep their place, so they can be put back. */
  out: string[]
}

/** Another one after every change, so that nobody changes or sends a paper they haven't seen */
export const versionOf = ({ madeAt, edits }: Pick<Issue, 'madeAt' | 'edits'>) => `${madeAt}/${edits}`

/** Longer than handing it over can take, so one this old was cut off */
const SENDING_LASTS = 5 * 60 * 1000
export const isSending = ({ sendingAt }: Pick<Issue, 'sendingAt'>, now: Date) => sendingAt !== undefined && now.getTime() - Date.parse(sendingAt) < SENDING_LASTS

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
export function toPaper({ edition, subjects, reports, briefs, notes = [], out, ...rest }: Issue): Paper {
  const [lead = null, second = null, ...stories] = reportsIn({ reports, out }).map((r) => (r.plain ? { ...r, picture: null } : r))
  return {
    ...rest,
    edition: { ...edition, from: new Date(edition.from), to: new Date(edition.to) },
    subjectOf: (stream) => subjects[stream ?? ''] ?? subjects[''],
    news: { lead, second, stories, also: briefs.filter((b) => !out.includes(b.id)) },
    notes: notes.filter((n) => !out.includes(n.id)),
  }
}

/** Where a report is printed: "in " is followed by its stream, or by nothing for news without one */
export type Place = 'lead' | 'front' | `in ${string}`
export const inSection = (stream: string | null): Place => `in ${stream ?? ''}`

export function placeOf(issue: Pick<Issue, 'reports' | 'out'>, id: string): Place {
  const at = reportsIn(issue).findIndex((r) => r.id === id)
  const report = issue.reports.find((r) => r.id === id)
  return at === 0 ? 'lead' : at === 1 ? 'front' : inSection(report?.stream ?? null)
}

/** The sections inside, in the order they are printed */
export const sectionsOf = ({ reports, briefs, out }: Pick<Issue, 'reports' | 'briefs' | 'out'>): Place[] =>
  [...new Set([...reportsIn({ reports, out }).slice(2), ...briefs.filter((b) => !out.includes(b.id))].map((a) => inSection(a.stream)))]

/** Where a report can go: the sections in this paper first, then the ones it could have */
export const placesIn = (issue: Issue): Place[] => [...new Set<Place>(['lead', 'front', ...sectionsOf(issue), ...Object.keys(issue.subjects).map((s): Place => `in ${s}`)])]

/** The reports inside, section by section. Any other section comes last. */
function inOrder(reports: Report[], out: string[], sections: Place[]): Report[] {
  const shown = reportsIn({ reports, out })
  const front = shown.length > 2 ? reports.indexOf(shown[1]) + 1 : reports.length
  const rank = (r: Report) => sections.indexOf(inSection(r.stream)) + 1 || sections.length + 1
  return [...reports.slice(0, front), ...reports.slice(front).sort((a, b) => rank(a) - rank(b))]
}

/**
 * Moves a report, and the others make room. Inside, it joins the section it is
 * put in: in front of the one named, or else at its end.
 */
export function place<T extends Pick<Issue, 'reports' | 'briefs' | 'out'>>(issue: T, id: string, to: Place, before?: string | null): T {
  const shown = reportsIn(issue)
  const report = shown.find((r) => r.id === id)
  if (!report || before === id || (before === undefined && placeOf(issue, id) === to)) return issue
  const order = sectionsOf(issue)
  const printed = inOrder(issue.reports, issue.out, order)

  const others = reportsIn({ reports: printed, out: issue.out }).filter((r) => r !== report)
  let at = to === 'lead' ? 0 : 1
  if (to !== 'lead' && to !== 'front') {
    const named = others.findIndex((r) => r.id === before)
    const last = others.findLastIndex((r, i) => i > 1 && inSection(r.stream) === to)
    // The first two are on the front
    at = Math.max(2, named >= 0 ? named : last >= 0 ? last + 1 : others.length)
  }
  // In front of the one that is there now, so that the ones left out keep their place too
  const next = others[at]
  const reports = printed.filter((r) => r !== report)
  reports.splice(next ? reports.indexOf(next) : reports.length, 0, to === 'lead' || to === 'front' ? report : { ...report, stream: to.slice(3) || null })
  // One that came down from the front goes to its own section, wherever that is
  return { ...issue, reports: inOrder(reports, issue.out, order) }
}

export const takeOut = <T extends Pick<Issue, 'out'>>(issue: T, id: string, out: boolean): T => ({ ...issue, out: out ? [...new Set([...issue.out, id])] : issue.out.filter((o) => o !== id) })

/** Text as it is typed, with an empty line between paragraphs */
export const toText = (paragraphs: string[]) => paragraphs.join('\n\n')
export const toParagraphs = (text: string) => text.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean)

/** One place in the paper, with what is printed there */
export interface Group {
  place: Place
  ids: string[]
}

/** Where one step up or down takes an article. Null when it can't go further. */
export function step(groups: Group[], id: string, down: boolean): { place: Place; before: string | null } | null {
  const at = groups.findIndex((g) => g.ids.includes(id))
  if (at < 0) return null
  const { place: here, ids } = groups[at]
  const i = ids.indexOf(id)
  if (down ? i < ids.length - 1 : i > 0) return { place: here, before: ids[down ? i + 2 : i - 1] ?? null }
  const next = groups[at + (down ? 1 : -1)]
  return next ? { place: next.place, before: (down && next.ids[0]) || null } : null
}
