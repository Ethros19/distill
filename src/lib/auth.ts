import { after } from 'next/server'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { getSessionCookie } from 'better-auth/cookies'
import { createAccessControl } from 'better-auth/plugins/access'
import { emailOTP } from 'better-auth/plugins/email-otp'
import { organization } from 'better-auth/plugins/organization'
import { defaultStatements } from 'better-auth/plugins/organization/access'
import { eq, lt } from 'drizzle-orm'
import { db } from './db'
import * as t from './auth-schema'
import { sendSignInCode } from './auth-email'
import { getWorkspaceProfile } from './company-config'
import { photoOf } from './people'
import { isRole, type Role } from './permissions'
import { removeSubscriber } from './subscribers'

const ac = createAccessControl(defaultStatements)

export const auth = betterAuth({
  appName: 'Distill',
  database: drizzleAdapter(db, {
    provider: 'pg',
    schema: {
      user: t.authUsers,
      session: t.authSessions,
      account: t.authAccounts,
      verification: t.authVerifications,
      rateLimit: t.authRateLimits,
      organization: t.organizations,
      member: t.members,
      invitation: t.invitations,
    },
  }),
  // Checked against the database on every request, so removing someone takes effect at once
  session: { expiresIn: 30 * 24 * 60 * 60, disableSessionRefresh: true },
  rateLimit: { storage: 'database' },
  advanced: {
    database: { joins: true },
    // Answering before the email goes out keeps response times from showing who has an account
    backgroundTasks: { handler: (task) => after(() => task) },
  },
  plugins: [
    emailOTP({
      sendVerificationOTP: ({ email, otp }) => sendSignInCode(email, otp),
      expiresIn: 10 * 60,
      allowedAttempts: 5,
      // Per internet address. The default of 3 would block a team signing in from one office.
      rateLimit: { window: 60, max: 10 },
      storeOTP: 'hashed',
      // Only people an Account Admin has added can sign in
      disableSignUp: true,
    }),
    organization({
      ac,
      roles: {
        accountAdmin: ac.newRole({ member: ['create', 'update', 'delete'] }),
        contentAdmin: ac.newRole({ member: [] }),
        user: ac.newRole({ member: [] }),
      },
      // The library refuses to remove or demote the last person with this role
      creatorRole: 'accountAdmin',
      allowUserToCreateOrganization: false,
      disableOrganizationDeletion: true,
    }),
  ],
})

export interface Access {
  userId: string
  email: string
  name: string
  role: Role
  /** Their headshot's id */
  photo: string | null
}

/** Who is making this request, or null when they aren't signed in or no longer belong here */
export async function getAccess(headers: Headers): Promise<Access | null> {
  // This runs before every page, so the role is looked up while the session is being
  // checked. Only getSession decides if the cookie is genuine: until then the role is a guess.
  const token = getSessionCookie(headers)?.split('.')[0]
  const [session, guess] = await Promise.all([
    auth.api.getSession({ headers }),
    token
      ? db
          .select({ userId: t.members.userId, role: t.members.role })
          .from(t.members)
          .innerJoin(t.authSessions, eq(t.authSessions.userId, t.members.userId))
          .where(eq(t.authSessions.token, token))
          .limit(1)
          .then(([row]) => row)
      : undefined,
  ])
  if (!session) return null
  const member =
    guess?.userId === session.user.id
      ? guess
      : (await db.select({ role: t.members.role }).from(t.members).where(eq(t.members.userId, session.user.id)).limit(1))[0]
  if (!member || !isRole(member.role)) return null
  const { id, email, name, image } = session.user
  return { userId: id, email, name, role: member.role, photo: photoOf(image) }
}

/** This copy's company, created on first use */
export async function getOrganizationId(): Promise<string> {
  const find = () => db.select({ id: t.organizations.id }).from(t.organizations).limit(1)
  const [existing] = await find()
  if (existing) return existing.id
  const { companyName } = await getWorkspaceProfile()
  // The fixed slug makes two first requests at once settle on one row
  await db
    .insert(t.organizations)
    .values({ id: crypto.randomUUID(), name: companyName ?? 'Distill', slug: 'default' })
    .onConflictDoNothing()
  return (await find())[0].id
}

export class PersonExistsError extends Error {}

/** Let someone sign in. Callers check permission first. */
export async function addPerson(person: { email: string; name: string; role: Role }): Promise<void> {
  const email = person.email.trim().toLowerCase()
  const organizationId = await getOrganizationId()
  const { internalAdapter } = await auth.$context
  const found = await internalAdapter.findUserByEmail(email)
  if (found) {
    const [member] = await db.select({ id: t.members.id }).from(t.members).where(eq(t.members.userId, found.user.id)).limit(1)
    if (member) throw new PersonExistsError()
  }
  const user = found?.user ?? (await internalAdapter.createUser({ email, name: person.name.trim() || email, emailVerified: false }, { method: 'admin' }))
  await auth.api.addMember({ body: { userId: user.id, organizationId, role: person.role } })
}

/** Forget someone who has been removed, signing them out everywhere and stopping their Signals email */
export async function deletePerson(userId: string): Promise<void> {
  const [gone] = await db.delete(t.authUsers).where(eq(t.authUsers.id, userId)).returning({ email: t.authUsers.email })
  if (gone) await removeSubscriber(gone.email)
}

/**
 * ADMIN_EMAIL becomes the first Account Admin when they first ask for a code.
 * Does nothing once anyone is an Account Admin.
 */
export async function ensureFirstAdmin(email: string): Promise<void> {
  const first = process.env.ADMIN_EMAIL?.trim().toLowerCase()
  if (!first || email.trim().toLowerCase() !== first) return
  const [admin] = await db.select({ id: t.members.id }).from(t.members).where(eq(t.members.role, 'accountAdmin')).limit(1)
  if (admin) return
  try {
    await addPerson({ email: first, name: '', role: 'accountAdmin' })
  } catch (error) {
    if (!(error instanceof PersonExistsError)) throw error
  }
}

/** Clean up expired sessions and codes (called daily) */
export async function cleanExpiredSessions(): Promise<void> {
  const now = new Date()
  await db.delete(t.authSessions).where(lt(t.authSessions.expiresAt, now))
  await db.delete(t.authVerifications).where(lt(t.authVerifications.expiresAt, now))
}
