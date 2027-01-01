export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { asc, eq, max } from 'drizzle-orm'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getCurrentAccess } from '@/lib/current-access'
import { authSessions, authUsers, members } from '@/lib/auth-schema'
import { db } from '@/lib/db'
import { photoOf } from '@/lib/people'
import { hasRole, isRole } from '@/lib/permissions'
import { listSubscribers } from '@/lib/subscribers'
import { UsersClient } from './users-client'

export const metadata: Metadata = { title: 'Users | Distill' }

export default async function UsersPage() {
  const access = await getCurrentAccess()
  if (!access || !hasRole(access.role, 'accountAdmin')) redirect('/dashboard')

  const [subscribers, rows] = await Promise.all([
    listSubscribers(),
    db
    .select({
      id: members.id,
      userId: authUsers.id,
      name: authUsers.name,
      email: authUsers.email,
      image: authUsers.image,
      role: members.role,
      verified: authUsers.emailVerified,
      lastSignIn: max(authSessions.createdAt),
    })
    .from(members)
    .innerJoin(authUsers, eq(authUsers.id, members.userId))
    .leftJoin(authSessions, eq(authSessions.userId, authUsers.id))
    .groupBy(members.id, authUsers.id)
    .orderBy(asc(members.createdAt)),
  ])

  const signals = new Set(subscribers.filter((s) => s.active).map((s) => s.email))
  const signIn = new Set(rows.map((r) => r.email))

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h2 className="font-display text-xl text-ink">Users</h2>
        <p className="mt-1 text-sm text-dim">Your team in Distill, and who gets the weekly Signals email. Signals is private and includes your calls. Newsletter readers are on the <Link href="/dashboard/publish/newsletter#readers" className="text-accent hover:text-ink">Newsletter page</Link>. Users sign in with a code sent to their email, so there are no passwords to manage. Newsletter readers see a person&apos;s name and photo beside anything they write in it.</p>
      </div>
      <UsersClient
        people={rows.map(({ userId, role, image, ...p }) => ({
          ...p,
          photo: photoOf(image),
          role: isRole(role) ? role : 'user',
          isYou: userId === access.userId,
          signals: signals.has(p.email),
        }))}
        emailOnly={subscribers.filter((s) => !signIn.has(s.email)).map(({ email, name }) => ({ email, name: name ?? '', signals: signals.has(email) }))}
      />
    </div>
  )
}
