export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { contentAdmins } from '@/lib/admins'
import { getCurrentAccess } from '@/lib/current-access'
import { placeOf, toPaper, toText, versionOf, waitingFor, type Issue } from '@/lib/paper/issue'
import type { PaperOptions } from '@/lib/paper/options'
import { renderPaper } from '@/lib/paper/render'
import { asPage, dayState, getIssue, getOptions, getSource } from '@/lib/paper/store'
import { clock, dateLine } from '@/lib/paper/when'
import { workStates } from '@/lib/paper/work'
import { hasRole } from '@/lib/permissions'
import { PaperDesk } from './paper-desk'
import type { Article, Proof } from './proof'

export const metadata: Metadata = { title: 'Daily paper | Distill' }

async function proofOf(issue: Issue, { hour, timeZone, readers }: PaperOptions): Promise<Proof> {
  const printed = renderPaper(toPaper(issue), { marks: true })
  const { day } = issue.edition
  const state = await dayState(day)
  const articles: Article[] = [
    ...issue.reports.map((r) => ({
      kind: 'report' as const,
      id: r.id,
      headline: r.headline,
      standfirst: r.standfirst,
      text: toText(r.paragraphs),
      forUs: r.forUs,
      plain: Boolean(r.plain),
      hasPicture: Boolean(r.picture),
      place: placeOf(issue, r.id),
      url: r.url,
      publication: r.publication,
      out: issue.out.includes(r.id),
    })),
    ...issue.briefs.map((b) => ({ kind: 'brief' as const, id: b.id, headline: b.text, url: b.url, publication: b.publication, out: issue.out.includes(b.id) })),
  ]
  return {
    version: versionOf(issue),
    date: dateLine(day),
    madeAt: issue.madeAt,
    sentAt: issue.sentAt ?? null,
    arrives: issue.arrivesAt ?? clock(day, timeZone, hour).toISOString(),
    to: !issue.sentAt || issue.partly ? waitingFor(issue, readers) : [],
    gone: state === 'done',
    waits: state === 'held',
    by: issue.by ?? null,
    subject: printed.subject,
    html: asPage(printed),
    articles,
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
