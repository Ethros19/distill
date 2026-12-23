import { timingSafeEqual } from 'crypto'

/** True when the request carries `secret` as its bearer token. Never true when the secret isn't set. */
export function hasBearer(request: Request, secret: string | undefined): boolean {
  if (!secret) return false
  const given = Buffer.from(request.headers.get('authorization') ?? '')
  const expected = Buffer.from(`Bearer ${secret}`)
  return given.length === expected.length && timingSafeEqual(given, expected)
}
