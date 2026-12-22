export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { asc, eq, max } from 'drizzle-orm'
import { headers } from 'next/headers'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getAccess } from '@/lib/auth'
import { authSessions, authUsers, members } from '@/lib/auth-schema'
import { db } from '@/lib/db'
import { hasRole, isRole } from '@/lib/permissions'
import { listSubscribers } from '@/lib/subscribers'
import { PeopleClient } from './people-client'

export const metadata: Metadata = { title: 'People | Distill' }

export default async function PeoplePage() {
  const access = await getAccess(await headers())
  if (!access || !hasRole(access.role, 'accountAdmin')) redirect('/dashboard')

  const subscribers = await listSubscribers()
  const rows = await db
    .select({
      id: members.id,
      userId: authUsers.id,
      name: authUsers.name,
      email: authUsers.email,
      role: members.role,
      verified: authUsers.emailVerified,
      lastSignIn: max(authSessions.createdAt),
    })
    .from(members)
    .innerJoin(authUsers, eq(authUsers.id, members.userId))
    .leftJoin(authSessions, eq(authSessions.userId, authUsers.id))
    .groupBy(members.id, authUsers.id)
    .orderBy(asc(members.createdAt))

  const editions = new Map(subscribers.map((s) => [s.email, s.active ? s.edition : ('off' as const)]))
  const signIn = new Set(rows.map((r) => r.email))

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h2 className="font-display text-xl text-ink">People</h2>
        <p className="mt-1 text-sm text-dim">Who can sign in, and who gets the weekly email. Newsletter is market news, safe to share. It goes out once someone reviews and sends it. Signals is private, includes your calls, and goes out by itself each week. <Link href="/dashboard/settings/email" className="text-accent hover:text-ink">Change how they look</Link>. People sign in with a code sent to their email, so there are no passwords to manage.</p>
      </div>
      <PeopleClient
        people={rows.map(({ userId, role, ...p }) => ({
          ...p,
          role: isRole(role) ? role : 'user',
          isYou: userId === access.userId,
          edition: editions.get(p.email) ?? 'off',
        }))}
        emailOnly={subscribers.filter((s) => !signIn.has(s.email)).map(({ email, name }) => ({ email, name: name ?? '', edition: editions.get(email) ?? 'off' }))}
      />
    </div>
  )
}
