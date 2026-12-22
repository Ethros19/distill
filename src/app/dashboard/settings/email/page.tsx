export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { headers } from 'next/headers'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getAccess } from '@/lib/auth'
import { hasRole } from '@/lib/permissions'
import { getEmailBrand, getEmailDesign } from '@/lib/weekly-email'
import { EmailSettings } from './email-settings'

export const metadata: Metadata = { title: 'Email settings | Distill' }

export default async function EmailSettingsPage() {
  const access = await getAccess(await headers())
  if (!access || !hasRole(access.role, 'contentAdmin')) redirect('/dashboard')
  const [design, brand] = await Promise.all([getEmailDesign(), getEmailBrand('')])

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl text-ink">Email settings</h2>
        <p className="mt-1 text-sm text-dim">
          Choose what goes in each weekly email and how it looks.
          {hasRole(access.role, 'accountAdmin') && (
            <>
              {' '}Choose who gets Signals on the{' '}
              <Link href="/dashboard/users" className="text-accent hover:text-ink">Users page</Link>.
            </>
          )}
          {' '}Newsletter readers are on the{' '}
          <Link href="/dashboard/settings/newsletter" className="text-accent hover:text-ink">Newsletter page</Link>.
        </p>
      </div>
      <EmailSettings initial={design} logo={brand.logo} companyName={brand.companyName ?? ''} you={access.email} />
    </div>
  )
}
