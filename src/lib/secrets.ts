import crypto from 'crypto'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { settings } from '@/lib/schema'

/**
 * Encryption at rest for credentials kept in the settings table.
 *
 * Values are sealed with AES-256-GCM under SECRETS_ENCRYPTION_KEY, which
 * lives only in the deployment environment. A copy of the database (backup,
 * branch, leaked DATABASE_URL) holds ciphertext only. The setting's key name
 * is bound in as associated data, so a ciphertext cannot be moved to another
 * row and decrypted there.
 *
 * Stored format: enc:v1:<iv>:<tag>:<ciphertext>  (base64url parts)
 */

/** Settings rows that hold credentials and must never be stored in plain text */
export const SECRET_SETTING_KEYS = [
  'api_key_anthropic',
  'api_key_openai',
  'api_key_linear',
  'api_key_granola',
  'api_key_resend',
  'webhook_secret_resend',
  'webhook_secret_linear',
  'api_key_paper_figures',
] as const
export type SecretSettingKey = (typeof SECRET_SETTING_KEYS)[number]

const PREFIX = 'enc:v1:'
const IV_BYTES = 12

export class SecretsNotConfiguredError extends Error {
  constructor() {
    super(
      'SECRETS_ENCRYPTION_KEY is not set, so keys cannot be stored in Distill. ' +
        'Set it (openssl rand -base64 32) or configure the key as an environment variable instead.',
    )
    this.name = 'SecretsNotConfiguredError'
  }
}

function masterKey(): Buffer | null {
  const raw = process.env.SECRETS_ENCRYPTION_KEY?.trim()
  if (!raw) return null
  const key = Buffer.from(raw, 'base64')
  if (key.length !== 32) {
    throw new Error('SECRETS_ENCRYPTION_KEY must be 32 bytes, base64-encoded (openssl rand -base64 32)')
  }
  return key
}

export function isSecretsConfigured(): boolean {
  try {
    return masterKey() !== null
  } catch {
    return false
  }
}

export function isEncrypted(stored: string): boolean {
  return stored.startsWith(PREFIX)
}

export function encryptSecret(plaintext: string, settingKey: string): string {
  const key = masterKey()
  if (!key) throw new SecretsNotConfiguredError()
  const iv = crypto.randomBytes(IV_BYTES)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(settingKey))
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return PREFIX + [iv, tag, ciphertext].map((b) => b.toString('base64url')).join(':')
}

export function decryptSecret(stored: string, settingKey: string): string {
  if (!isEncrypted(stored)) throw new Error('Value is not encrypted')
  const key = masterKey()
  if (!key) throw new SecretsNotConfiguredError()
  const [ivB64, tagB64, ctB64] = stored.slice(PREFIX.length).split(':')
  if (!ivB64 || !tagB64 || ctB64 === undefined) throw new Error('Malformed encrypted value')
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'))
  decipher.setAAD(Buffer.from(settingKey))
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'))
  return Buffer.concat([
    decipher.update(Buffer.from(ctB64, 'base64url')),
    decipher.final(),
  ]).toString('utf8')
}

/**
 * Read a credential from settings, decrypted. Returns null when it is not
 * stored or cannot be decrypted (callers then fall back to env vars).
 * A legacy plain-text value is encrypted in place when possible, or removed
 * when it can't be, so plain-text keys never stay in the database.
 */
export async function getSecretSetting(settingKey: SecretSettingKey): Promise<string | null> {
  const row = await db.query.settings.findFirst({ where: eq(settings.key, settingKey) })
  if (!row?.value) return null

  if (isEncrypted(row.value)) {
    try {
      return decryptSecret(row.value, settingKey)
    } catch (error) {
      console.error(`[secrets] could not decrypt ${settingKey}:`, error instanceof Error ? error.message : error)
      return null
    }
  }

  // Legacy plain text: seal it now, or drop it rather than keep it exposed
  if (isSecretsConfigured()) {
    await setSecretSetting(settingKey, row.value)
  } else {
    console.error(`[secrets] removed plain-text ${settingKey} from settings: SECRETS_ENCRYPTION_KEY is not set`)
    await deleteSecretSetting(settingKey)
  }
  return row.value
}

/** Store a credential encrypted. Throws SecretsNotConfiguredError without a master key. */
export async function setSecretSetting(settingKey: SecretSettingKey, plaintext: string): Promise<void> {
  const value = encryptSecret(plaintext, settingKey)
  await db
    .insert(settings)
    .values({ key: settingKey, value, updatedAt: new Date() })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } })
}

export async function deleteSecretSetting(settingKey: SecretSettingKey): Promise<void> {
  await db.delete(settings).where(eq(settings.key, settingKey))
}

/** "••••••••abcd" — enough to recognise a key, never enough to use it */
export function maskSecret(value: string): string {
  if (value.length <= 8) return '••••••••'
  return '••••••••' + value.slice(-4)
}
