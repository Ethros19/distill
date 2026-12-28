import { describe, expect, it } from 'vitest'
import { hasRole, requiredRole } from '@/lib/permissions'

describe('requiredRole', () => {
  it.each([
    ['GET', '/dashboard', 'user'],
    ['POST', '/api/chat', 'user'],
    ['POST', '/api/intake/linkedin', 'user'],
    ['POST', '/api/intake/granola', 'contentAdmin'],
    ['DELETE', '/api/inputs/1', 'contentAdmin'],
    ['POST', '/api/synthesis', 'contentAdmin'],
    ['GET', '/api/accounts', 'contentAdmin'],
    ['GET', '/dashboard/publish', 'user'],
    ['GET', '/dashboard/publish/linkedin', 'user'],
    ['GET', '/dashboard/publish/web-page', 'contentAdmin'],
    ['GET', '/dashboard/publish/web-page/some-issue', 'contentAdmin'],
    ['GET', '/dashboard/publish/tone', 'contentAdmin'],
    ['POST', '/api/settings/newsletter/linkedin', 'user'],
    ['POST', '/api/settings/newsletter', 'contentAdmin'],
    ['POST', '/api/settings/newsletter-page', 'contentAdmin'],
    ['PUT', '/api/me/photo', 'user'],
    ['GET', '/dashboard/product-context', 'contentAdmin'],
    ['PUT', '/api/settings/granola', 'contentAdmin'],
    ['PUT', '/api/settings/documents', 'contentAdmin'],
    ['DELETE', '/api/settings/granola', 'accountAdmin'],
    ['GET', '/api/settings/api-keys', 'accountAdmin'],
    ['DELETE', '/api/people/1', 'accountAdmin'],
    ['GET', '/dashboard/integrations', 'accountAdmin'],
  ])('%s %s needs %s', (method, path, role) => {
    expect(requiredRole(method, path)).toBe(role)
  })

  it('gives a write route nobody listed to Content Admins only', () => {
    expect(requiredRole('POST', '/api/something-new')).toBe('contentAdmin')
  })

  it('does not mistake a longer name for a listed one', () => {
    expect(requiredRole('POST', '/api/chat-export')).toBe('contentAdmin')
  })
})

describe('hasRole', () => {
  it('ranks roles and refuses no role', () => {
    expect(hasRole('accountAdmin', 'contentAdmin')).toBe(true)
    expect(hasRole('user', 'contentAdmin')).toBe(false)
    expect(hasRole(null, 'user')).toBe(false)
  })
})
