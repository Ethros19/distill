export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { contentAdmins } from '@/lib/admins'
import { getCurrentAccess } from '@/lib/current-access'
import { isSending, placeOf, placesIn, sectionsOf, toPaper, versionOf, waitingFor, type Issue, type Place } from '@/lib/paper/issue'
import type { PaperOptions } from '@/lib/paper/options'
import { renderPaper } from '@/lib/paper/render'
import { asPage, dayState, getIssue, getOptions, getSource } from '@/lib/paper/store'
import { clock, dateLine } from '@/lib/paper/when'
import { toEdit } from '@/lib/paper/words'
import { workStates } from '@/lib/paper/work'
import { hasRole } from '@/lib/permissions'
import { PaperDesk } from './paper-desk'
import type { Article, PlaceName, Proof } from './proof'

export const metadata: Metadata = { title: 'Daily paper | Distill' }

async function proofOf(issue: Issue, { hour, timeZone, readers }: PaperOptions): Promise<Proof> {
  const printed = renderPaper(toPaper(issue), { marks: true })
  const { day } = issue.edition
  const sending = isSending(issue, new Date())
  const state = await dayState(day)
  const subjectOf = (place: Place) => issue.subjects[place.slice(3)] ?? issue.subjects['']
  const named = (place: Place): PlaceName => ({ value: place, label: place === 'lead' ? 'Leads the front page' : place === 'front' ? 'Front page, below the lead' : `Inside, under ${subjectOf(place)}` })
  const articles: Article[] = [
    ...issue.reports.map((r) => ({
      kind: 'report' as const,
      id: r.id,
      headline: r.headline,
      standfirst: r.standfirst,
      text: toEdit(r),
      forUs: r.forUs,
      plain: Boolean(r.plain),
      picture: r.picture && `data:image/png;base64,${r.picture.png.toString('base64')}`,
      credit: r.picture?.credit ?? '',
      own: Boolean(r.own),
      place: placeOf(issue, r.id),
      url: r.url,
      publication: r.publication,
      out: issue.out.includes(r.id),
    })),
    ...issue.briefs.map((b) => ({ kind: 'brief' as const, id: b.id, headline: b.text, url: b.url, publication: b.publication, out: issue.out.includes(b.id) })),
    ...(issue.notes ?? []).map((n) => ({ kind: 'note' as const, id: n.id, headline: n.headline, text: n.text, url: n.url, publication: n.from, out: issue.out.includes(n.id) })),
  ]
  return {
    version: versionOf(issue),
    date: dateLine(day),
    madeAt: issue.madeAt,
    sentAt: issue.sentAt ?? null,
    sending,
    arrives: issue.arrivesAt ?? clock(day, timeZone, hour).toISOString(),
    to: !sending && (!issue.sentAt || issue.partly) ? waitingFor(issue, readers) : [],
    gone: state === 'done',
    waits: state === 'held',
    by: issue.by ?? null,
    subject: printed.subject,
    html: asPage(printed),
    hasFigures: Boolean(issue.ticker),
    hasWork: Boolean(issue.work),
    articles,
    sections: sectionsOf(issue).map((place) => ({ value: place, label: subjectOf(place) })),
    places: placesIn(issue).map(named),
    noRoom: articles.filter((a) => !a.out && !printed.articles.includes(a.id)).map((a) => a.headline),
  }
}

export default async function PaperPage() {
  const access = await getCurrentAccess()
  if (!access || !hasRole(access.role, 'contentAdmin')) redirect('/dashboard/publish/linkedin')
  const [options, source, issue, states, admins] = await Promise.all([getOptions(), getSource(), getIssue(), workStates(), contentAdmins()])

  return (
    <PaperDesk
      options={options}
      figures={{ address: source?.address ?? '', hasKey: Boolean(source?.key) }}
      proof={issue && (await proofOf(issue, options))}
      company={issue?.company ?? 'us'}
      states={[...new Set([...options.waiting, ...states])]}
      zones={Intl.supportedValuesOf('timeZone')}
      admins={admins.map((a) => a.toLowerCase()).sort()}
      yourEmail={access.email.toLowerCase()}
      canConnect={hasRole(access.role, 'accountAdmin')}
    />
  )
}
