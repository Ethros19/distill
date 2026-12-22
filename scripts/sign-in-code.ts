/**
 * Print a one-time sign-in code, for copies of Distill that can't send email yet.
 *
 *   npx tsx --env-file=.env.local scripts/sign-in-code.ts you@company.com
 *
 * The person must already have access, or be ADMIN_EMAIL on a new copy. On the
 * sign-in page, choose "I already have a code". BETTER_AUTH_SECRET must match
 * the running app's.
 */
import { eq } from 'drizzle-orm'

async function main() {
  const email = process.argv[2]?.trim().toLowerCase()
  if (!email) throw new Error('Usage: npx tsx --env-file=.env.local scripts/sign-in-code.ts <email>')

  // Loaded late so a missing address is reported before a missing database
  const { auth, ensureFirstAdmin } = await import('../src/lib/auth')
  const { authUsers } = await import('../src/lib/auth-schema')
  const { db } = await import('../src/lib/db')

  await ensureFirstAdmin(email)
  const [user] = await db.select({ id: authUsers.id }).from(authUsers).where(eq(authUsers.email, email))
  if (!user) throw new Error(`${email} has no access. Add them on the People page, or set ADMIN_EMAIL on a new copy.`)

  const code = await auth.api.createVerificationOTP({ body: { email, type: 'sign-in' } })
  console.log(`Sign-in code for ${email}: ${code} (works once, expires in 10 minutes)`)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
