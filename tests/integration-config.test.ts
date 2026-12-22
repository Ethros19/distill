import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const plain: Record<string, string> = {}
const secret: Record<string, string> = {}
vi.mock('@/lib/schema', () => ({ settings: { key: 'key' } }))
vi.mock('drizzle-orm', () => ({ inArray: (_c: unknown, keys: string[]) => keys }))
vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        where: async (keys: string[]) => keys.filter((k) => k in plain).map((key) => ({ key, value: plain[key] })),
      }),
    }),
  },
}))
vi.mock('@/lib/secrets', () => ({ getSecretSetting: async (k: string) => secret[k] ?? null }))

import { getEmailConfig, getLinearConfig, invalidSetting } from '@/lib/integration-config'

beforeEach(() => {
  for (const o of [plain, secret]) for (const k of Object.keys(o)) delete o[k]
  for (const k of ['LINEAR_API_KEY', 'LINEAR_TEAM_ID', 'LINEAR_WEBHOOK_SECRET', 'LINEAR_INTAKE_ENABLED', 'RESEND_API_KEY', 'RESEND_WEBHOOK_SECRET', 'RESEND_FROM_ADDRESS', 'DIGEST_RECIPIENTS', 'INTAKE_EMAIL_ADDRESS'])
    vi.stubEnv(k, '')
})
afterEach(() => vi.unstubAllEnvs())

describe('getLinearConfig', () => {
  it('falls back to environment variables, so existing installs keep working', async () => {
    vi.stubEnv('LINEAR_API_KEY', 'env-key')
    vi.stubEnv('LINEAR_TEAM_ID', 'env-team')
    vi.stubEnv('LINEAR_INTAKE_ENABLED', 'true')
    expect(await getLinearConfig()).toMatchObject({ apiKey: 'env-key', teamId: 'env-team', configured: true, intakeEnabled: true })
  })

  it('prefers what is saved in the app, including turning intake off', async () => {
    vi.stubEnv('LINEAR_API_KEY', 'env-key')
    vi.stubEnv('LINEAR_TEAM_ID', 'env-team')
    vi.stubEnv('LINEAR_INTAKE_ENABLED', 'true')
    secret.api_key_linear = 'saved-key'
    plain.linear_intake_enabled = 'false'
    expect(await getLinearConfig()).toMatchObject({ apiKey: 'saved-key', teamId: 'env-team', intakeEnabled: false })
  })

  it('is not configured without a team', async () => {
    secret.api_key_linear = 'saved-key'
    plain.linear_intake_enabled = 'true'
    expect(await getLinearConfig()).toMatchObject({ configured: false, intakeEnabled: false })
  })
})

describe('getEmailConfig', () => {
  it('reads saved values and splits recipients', async () => {
    secret.api_key_resend = 're_saved'
    plain.digest_recipients = ' a@x.example, ,b@x.example '
    plain.intake_email_address = 'Intake <In@X.example>'
    expect(await getEmailConfig()).toMatchObject({
      apiKey: 're_saved',
      recipients: ['a@x.example', 'b@x.example'],
      intakeAddress: 'in@x.example',
      from: null,
    })
  })
})

describe('invalidSetting', () => {
  it.each([
    ['digest_recipients', 'a@x.example, nope'],
    ['digest_from_address', 'Acme'],
    ['intake_email_address', 'intake'],
    ['linear_intake_enabled', 'yes'],
  ])('rejects a bad %s', (key, value) => expect(invalidSetting(key, value)).toBeTruthy())
  it.each([
    ['digest_recipients', 'a@x.example,b@x.example'],
    ['digest_from_address', 'Acme <s@x.example>'],
    ['digest_from_address', 's@x.example'],
    ['digest_recipients', ''],
  ])('accepts %s = %s', (key, value) => expect(invalidSetting(key, value)).toBeNull())
})
