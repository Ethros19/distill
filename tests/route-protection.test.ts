import { readdirSync } from 'fs'
import path from 'path'
import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/auth', () => ({ getAccess: vi.fn() }))
import { config } from '@/middleware'

/** Routes that check a caller themselves (cron secret, webhook signature) or are public by design */
const OWN_CHECKS = ['/api/health', '/api/cron/', '/api/webhooks/', '/api/admin/clear-syntheses', '/api/unsubscribe']

const api = path.join(__dirname, '../src/app/api')
const routes = readdirSync(api, { recursive: true })
  .map(String)
  .filter((f) => path.basename(f) === 'route.ts')
  .map((f) => `/api/${path.dirname(f)}`)

describe('login protection', () => {
  it.each(routes.filter((r) => !OWN_CHECKS.some((p) => r.startsWith(p))))('%s requires a login', (route) => {
    const covered = config.matcher.some((m) => {
      const base = m.replace('/:path*', '')
      return route === base || (m.endsWith('/:path*') && route.startsWith(`${base}/`))
    })
    expect(covered).toBe(true)
  })
})
