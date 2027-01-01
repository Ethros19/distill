import { redirect } from 'next/navigation'
import { getCurrentAccess } from '@/lib/current-access'
import { hasRole } from '@/lib/permissions'

/** Publish starts where everything starts: with the articles */
export default async function PublishPage() {
  const access = await getCurrentAccess()
  if (!access) redirect('/login')
  redirect(hasRole(access.role, 'contentAdmin') ? '/dashboard/publish/web-page' : '/dashboard/publish/linkedin')
}
