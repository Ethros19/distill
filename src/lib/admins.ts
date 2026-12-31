import { eq, inArray } from 'drizzle-orm'
import { authUsers, members } from './auth-schema'
import { db } from './db'

/** Who can approve what goes out. Account Admins can too. */
export async function contentAdmins(): Promise<string[]> {
  const rows = await db.select({ email: authUsers.email }).from(members).innerJoin(authUsers, eq(authUsers.id, members.userId)).where(inArray(members.role, ['accountAdmin', 'contentAdmin']))
  return rows.map((r) => r.email)
}
