/** Who can do what. Safe to import from client components. */

export const ROLES = ['accountAdmin', 'contentAdmin', 'user'] as const
export type Role = (typeof ROLES)[number]

export const ROLE_INFO: Record<Role, { label: string; description: string }> = {
  accountAdmin: { label: 'Account Admin', description: 'Everything, including people, connections and keys' },
  contentAdmin: { label: 'Content Admin', description: 'Manages signals, sources, streams, accounts and settings' },
  user: { label: 'User', description: 'Reads everything on the dashboard, chats, adds feedback and writes their own LinkedIn posts' },
}

const RANK: Record<Role, number> = { user: 0, contentAdmin: 1, accountAdmin: 2 }

export function isRole(value: unknown): value is Role {
  return ROLES.includes(value as Role)
}

export function hasRole(role: Role | null | undefined, needed: Role): boolean {
  return role != null && RANK[role] >= RANK[needed]
}

const under = (path: string, bases: string[]) => bases.some((b) => path === b || path.startsWith(`${b}/`))

/** Reading and writing both need Account Admin */
const ACCOUNT_ADMIN = ['/dashboard/users', '/dashboard/integrations', '/api/people', '/api/settings/api-keys']

/** For everyone, though it sits under something that isn't. The route keeps the company's post to Content Admins. */
const EVERYONE = ['/api/settings/newsletter/linkedin']

/** Reading and writing both need Content Admin */
const CONTENT_ADMIN = [
  '/dashboard/sources',
  '/dashboard/accounts',
  '/dashboard/product-context',
  '/dashboard/publish/newsletter',
  '/dashboard/publish/paper',
  '/dashboard/publish/sent',
  '/dashboard/publish/tone',
  '/dashboard/publish/web-page',
  '/dashboard/settings',
  '/dashboard/setup',
  '/api/accounts',
  '/api/admin',
  '/api/settings',
  '/api/setup',
  '/api/sources',
]

/** Writes that everyone can make. Any other write needs Content Admin. */
const OPEN_WRITES = ['/api/me', '/api/chat', '/api/intake/paste', '/api/intake/url', '/api/intake/linkedin']

/** The least role that may make a request. New write routes are Content Admin unless listed above. */
export function requiredRole(method: string, path: string): Role {
  if (under(path, EVERYONE)) return 'user'
  // Choosing Granola folders is content; its key is not (saving one is checked in the route)
  if (path === '/api/settings/granola' && method === 'DELETE') return 'accountAdmin'
  if (under(path, ACCOUNT_ADMIN)) return 'accountAdmin'
  if (under(path, CONTENT_ADMIN)) return 'contentAdmin'
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return 'user'
  return under(path, OPEN_WRITES) ? 'user' : 'contentAdmin'
}
