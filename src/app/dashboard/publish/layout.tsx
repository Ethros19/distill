import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import type { ReactNode } from 'react'
import { getCurrentAccess } from '@/lib/current-access'
import { hasRole } from '@/lib/permissions'
import { PublishIntro } from './intro'
import { INTRO_COOKIE } from './intro-cookie'
import { PublishNav } from './publish-nav'

export default async function PublishLayout({ children }: { children: ReactNode }) {
  const access = await getCurrentAccess()
  if (!access) redirect('/login')
  // Everyone can post as themselves. The rest, which speaks for the company, is for admins.
  const admin = hasRole(access.role, 'contentAdmin')

  return (
    <div className="space-y-6 sm:space-y-8">
      {admin ? (
        <div className="border-b border-edge sm:flex sm:items-end sm:gap-8">
          <h2 className="font-display text-xl text-ink sm:pb-2.5">Publish</h2>
          <PublishNav />
        </div>
      ) : (
        <div>
          <h2 className="font-display text-xl text-ink">Publish</h2>
          <p className="mt-1 text-sm text-dim">Share the news of your market with your own network.</p>
        </div>
      )}
      <PublishIntro admin={admin} startOpen={(await cookies()).get(INTRO_COOKIE)?.value !== 'closed'} />
      {children}
    </div>
  )
}
