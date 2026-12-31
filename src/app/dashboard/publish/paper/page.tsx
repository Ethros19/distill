export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getCurrentAccess } from '@/lib/current-access'
import { asPage, getLast, getOptions, getSource } from '@/lib/paper/store'
import { workStates } from '@/lib/paper/work'
import { hasRole } from '@/lib/permissions'
import { PaperDesk } from './paper-desk'

export const metadata: Metadata = { title: 'Daily paper | Distill' }

export default async function PaperPage() {
  const access = await getCurrentAccess()
  if (!access || !hasRole(access.role, 'contentAdmin')) redirect('/dashboard/publish/linkedin')
  const [options, source, last, states] = await Promise.all([getOptions(), getSource(), getLast(), workStates()])

  return (
    <PaperDesk
      options={options}
      figures={{ address: source?.address ?? '', hasKey: Boolean(source?.key) }}
      last={last && { html: asPage(last), madeAt: last.madeAt, subject: last.subject }}
      states={[...new Set([...options.waiting, ...states])]}
      zones={Intl.supportedValuesOf('timeZone')}
      yourEmail={access.email}
      canConnect={hasRole(access.role, 'accountAdmin')}
    />
  )
}
