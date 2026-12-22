import { inArray } from 'drizzle-orm'
import { db } from './db'
import { settings } from './schema'
import { getSecretSetting } from './secrets'
import { parseIntakeAddress } from './intake-email'

/**
 * Linear and email configuration. A value saved in Distill wins; the
 * environment variable is the fallback. Credentials are stored encrypted.
 */

/** Settings that aren't credentials, and can be shown back in full */
export const PLAIN_INTEGRATION_KEYS = [
  'linear_team_id',
  'linear_intake_enabled',
  'intake_email_address',
  'digest_from_address',
  'digest_recipients',
] as const
export type PlainIntegrationKey = (typeof PLAIN_INTEGRATION_KEYS)[number]

const ADDRESS = /^[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+$/

export function parseRecipients(raw: string | null | undefined): string[] {
  return (raw ?? '').split(',').map((e) => e.trim()).filter(Boolean)
}

/** Why a value can't be saved, or null when it is fine */
export function invalidSetting(key: string, value: string): string | null {
  if (!value) return null
  switch (key) {
    case 'digest_recipients': {
      const bad = parseRecipients(value).find((e) => !ADDRESS.test(e))
      return bad ? `"${bad}" isn't an email address. Separate addresses with commas.` : null
    }
    case 'digest_from_address':
      return ADDRESS.test(value) || /^[^<>]+<[^\s@<>,]+@[^\s@<>,]+\.[^\s@<>,]+>$/.test(value)
        ? null
        : 'The sender should look like signals@yourdomain.com or Distill <signals@yourdomain.com>.'
    case 'intake_email_address':
      return parseIntakeAddress(value) ? null : "The intake address isn't an email address."
    case 'linear_intake_enabled':
      return value === 'true' || value === 'false' ? null : 'linear_intake_enabled must be true or false'
    default:
      return null
  }
}

async function plain(keys: PlainIntegrationKey[]): Promise<Partial<Record<PlainIntegrationKey, string>>> {
  const rows = await db.select().from(settings).where(inArray(settings.key, keys))
  return Object.fromEntries(rows.map((r) => [r.key, r.value.trim()]).filter(([, v]) => v))
}

const env = (name: string) => process.env[name]?.trim() || null

export interface LinearConfig {
  apiKey: string | null
  teamId: string | null
  webhookSecret: string | null
  /** Can create issues */
  configured: boolean
  /** Imports new Linear activity as inputs */
  intakeEnabled: boolean
}

export async function getLinearConfig(): Promise<LinearConfig> {
  const [saved, savedKey, savedSecret] = await Promise.all([
    plain(['linear_team_id', 'linear_intake_enabled']),
    getSecretSetting('api_key_linear'),
    getSecretSetting('webhook_secret_linear'),
  ])
  const apiKey = savedKey || env('LINEAR_API_KEY')
  const teamId = saved.linear_team_id || env('LINEAR_TEAM_ID')
  const configured = Boolean(apiKey && teamId)
  return {
    apiKey,
    teamId,
    webhookSecret: savedSecret || env('LINEAR_WEBHOOK_SECRET'),
    configured,
    intakeEnabled: configured && (saved.linear_intake_enabled ?? env('LINEAR_INTAKE_ENABLED')) === 'true',
  }
}

export interface EmailConfig {
  apiKey: string | null
  webhookSecret: string | null
  intakeAddress: string | null
  from: string | null
  recipients: string[]
}

export async function getEmailConfig(): Promise<EmailConfig> {
  const [saved, savedKey, savedSecret] = await Promise.all([
    plain(['intake_email_address', 'digest_from_address', 'digest_recipients']),
    getSecretSetting('api_key_resend'),
    getSecretSetting('webhook_secret_resend'),
  ])
  return {
    apiKey: savedKey || env('RESEND_API_KEY'),
    webhookSecret: savedSecret || env('RESEND_WEBHOOK_SECRET'),
    intakeAddress: parseIntakeAddress(saved.intake_email_address || env('INTAKE_EMAIL_ADDRESS')),
    from: saved.digest_from_address || env('RESEND_FROM_ADDRESS'),
    recipients: parseRecipients(saved.digest_recipients || env('DIGEST_RECIPIENTS')),
  }
}
