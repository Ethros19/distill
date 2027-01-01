export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getCurrentAccess } from '@/lib/current-access'
import { hasRole } from '@/lib/permissions'
import { getEmailBrand, getEmailDesign } from '@/lib/weekly-email'
import { SEND_WHEN, SIGNALS_WHEN } from '@/lib/send-time'
import { PublishSettings } from './publish-settings'

export const metadata: Metadata = { title: 'Publish settings | Distill' }

export default async function PublishSettingsPage() {
  const access = await getCurrentAccess()
  if (!access || !hasRole(access.role, 'contentAdmin')) redirect('/dashboard')
  const [design, brand] = await Promise.all([getEmailDesign(), getEmailBrand('')])

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl text-ink">Publish settings</h2>
        <p className="mt-1 text-sm text-dim">
          Choose how articles are written, how often you send and post, and how your web page and emails look. Signals goes to your team on {SIGNALS_WHEN}. The newsletter goes out on {SEND_WHEN}, {design.newsletter.every === 2 ? 'every 2 weeks' : 'every week'}, once someone approves it.
          {hasRole(access.role, 'accountAdmin') && (
            <>
              {' '}Choose who gets Signals on the{' '}
              <Link href="/dashboard/users" className="text-accent hover:text-ink">Users page</Link>.
            </>
          )}
          {' '}Newsletter readers are on the{' '}
          <Link href="/dashboard/publish/newsletter#readers" className="text-accent hover:text-ink">Newsletter page</Link>.
        </p>
      </div>
      <PublishSettings initial={design} logo={brand.logo} companyName={brand.companyName ?? ''} you={access.email} />
    </div>
  )
}
