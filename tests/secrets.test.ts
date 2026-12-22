import crypto from 'crypto'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const store = new Map<string, string>()

vi.mock('@/lib/schema', () => ({ settings: { key: 'settings.key' } }))
vi.mock('drizzle-orm', () => ({ eq: (_c: unknown, value: unknown) => ({ value }) }))
vi.mock('@/lib/db', () => ({
  db: {
    query: {
      settings: {
        findFirst: async ({ where }: { where: { value: string } }) => {
          const value = store.get(where.value)
          return value === undefined ? undefined : { key: where.value, value }
        },
      },
    },
    insert: () => ({
      values: (vals: { key: string; value: string }) => ({
        onConflictDoUpdate: async () => { store.set(vals.key, vals.value) },
      }),
    }),
    delete: () => ({
      where: async ({ value }: { value: string }) => { store.delete(value) },
    }),
  },
}))

import {
  decryptSecret,
  encryptSecret,
  getSecretSetting,
  isEncrypted,
  setSecretSetting,
  SecretsNotConfiguredError,
} from '@/lib/secrets'

const KEY = crypto.randomBytes(32).toString('base64')

beforeEach(() => {
  store.clear()
  vi.stubEnv('SECRETS_ENCRYPTION_KEY', KEY)
})
afterEach(() => vi.unstubAllEnvs())

describe('encryptSecret / decryptSecret', () => {
  it('round-trips and never contains the plaintext', () => {
    const sealed = encryptSecret('grn_supersecret123', 'api_key_granola')
    expect(isEncrypted(sealed)).toBe(true)
    expect(sealed).not.toContain('supersecret')
    expect(decryptSecret(sealed, 'api_key_granola')).toBe('grn_supersecret123')
  })

  it('uses a fresh IV each time', () => {
    expect(encryptSecret('x', 'api_key_granola')).not.toBe(encryptSecret('x', 'api_key_granola'))
  })

  it('cannot be decrypted under another setting name', () => {
    const sealed = encryptSecret('sk-ant-abc', 'api_key_anthropic')
    expect(() => decryptSecret(sealed, 'api_key_granola')).toThrow()
  })

  it('rejects tampered ciphertext', () => {
    const sealed = encryptSecret('sk-ant-abc', 'api_key_anthropic')
    const parts = sealed.split(':')
    const ct = Buffer.from(parts[4], 'base64url')
    ct[0] ^= 1
    parts[4] = ct.toString('base64url')
    expect(() => decryptSecret(parts.join(':'), 'api_key_anthropic')).toThrow()
  })

  it('fails with a different master key', () => {
    const sealed = encryptSecret('sk-ant-abc', 'api_key_anthropic')
    vi.stubEnv('SECRETS_ENCRYPTION_KEY', crypto.randomBytes(32).toString('base64'))
    expect(() => decryptSecret(sealed, 'api_key_anthropic')).toThrow()
  })

  it('refuses to encrypt without a master key', () => {
    vi.stubEnv('SECRETS_ENCRYPTION_KEY', '')
    expect(() => encryptSecret('x', 'api_key_granola')).toThrow(SecretsNotConfiguredError)
  })

  it('rejects a master key of the wrong length', () => {
    vi.stubEnv('SECRETS_ENCRYPTION_KEY', Buffer.alloc(16).toString('base64'))
    expect(() => encryptSecret('x', 'api_key_granola')).toThrow(/32 bytes/)
  })
})

describe('settings storage', () => {
  it('stores only ciphertext', async () => {
    await setSecretSetting('api_key_granola', 'grn_abcdefgh1234')
    expect(store.get('api_key_granola')).not.toContain('grn_')
    expect(await getSecretSetting('api_key_granola')).toBe('grn_abcdefgh1234')
  })

  it('encrypts a legacy plain-text value in place on read', async () => {
    store.set('api_key_anthropic', 'sk-ant-legacy')
    expect(await getSecretSetting('api_key_anthropic')).toBe('sk-ant-legacy')
    expect(isEncrypted(store.get('api_key_anthropic')!)).toBe(true)
  })

  it('removes a legacy plain-text value when it cannot be encrypted', async () => {
    vi.stubEnv('SECRETS_ENCRYPTION_KEY', '')
    store.set('api_key_openai', 'sk-legacy')
    expect(await getSecretSetting('api_key_openai')).toBe('sk-legacy')
    expect(store.has('api_key_openai')).toBe(false)
  })

  it('returns null (env fallback) when the value cannot be decrypted', async () => {
    await setSecretSetting('api_key_granola', 'grn_abcdefgh1234')
    vi.stubEnv('SECRETS_ENCRYPTION_KEY', crypto.randomBytes(32).toString('base64'))
    expect(await getSecretSetting('api_key_granola')).toBeNull()
  })
})
