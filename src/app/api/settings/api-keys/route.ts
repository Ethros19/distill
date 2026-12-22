import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { settings } from '@/lib/schema'
import { eq, inArray } from 'drizzle-orm'
import { PLAIN_INTEGRATION_KEYS, invalidSetting } from '@/lib/integration-config'
import { SYNTHESIZE_MODELS } from '@/lib/llm/synthesize-models'
import { recheckSource } from '@/lib/source-doctor/run'
import { openProblem, type SourceType } from '@/lib/source-doctor/types'
import {
  SECRET_SETTING_KEYS,
  SecretsNotConfiguredError,
  deleteSecretSetting,
  getSecretSetting,
  isSecretsConfigured,
  maskSecret,
  setSecretSetting,
  type SecretSettingKey,
} from '@/lib/secrets'

/** Plain configuration values (not credentials) */
const PLAIN_KEYS = ['llm_provider', 'synthesize_model', 'ollama_base_url', ...PLAIN_INTEGRATION_KEYS] as const

/** Which source to check again when a setting changes */
function sourceOf(key: string): SourceType | null {
  if (key.includes('linear')) return 'work'
  if (/resend|digest|intake_email/.test(key)) return 'email'
  return null
}

const ALLOWED_KEYS: readonly string[] = [...PLAIN_KEYS, ...SECRET_SETTING_KEYS]

function isSecretKey(key: string): key is SecretSettingKey {
  return (SECRET_SETTING_KEYS as readonly string[]).includes(key)
}

export async function GET() {
  const result: Record<string, string> = {}

  const plainRows = await db
    .select()
    .from(settings)
    .where(inArray(settings.key, [...PLAIN_KEYS]))
  for (const row of plainRows) {
    // An Ollama address can carry a login, so it stays masked
    if (row.key !== 'ollama_base_url') {
      result[row.key] = row.value
    } else if (row.value) {
      result[row.key] = maskSecret(row.value)
      result[`${row.key}_set`] = 'true'
    }
  }

  // Credentials are decrypted server-side only to build the mask
  for (const key of SECRET_SETTING_KEYS) {
    const value = await getSecretSetting(key)
    if (value) {
      result[key] = maskSecret(value)
      result[`${key}_set`] = 'true'
    }
  }

  result.secrets_storage = isSecretsConfigured() ? 'encrypted' : 'unavailable'
  return NextResponse.json(result)
}

export async function PUT(request: NextRequest) {
  let body: Record<string, string>
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const updates: { key: string; value: string }[] = []

  for (const [key, value] of Object.entries(body)) {
    if (!ALLOWED_KEYS.includes(key)) {
      return NextResponse.json({ error: `Invalid key: ${key}` }, { status: 422 })
    }

    // Don't save masked values (user didn't change the field)
    if (typeof value === 'string' && value.startsWith('••••')) {
      continue
    }

    if (typeof value !== 'string') {
      return NextResponse.json({ error: `Value for ${key} must be a string` }, { status: 422 })
    }

    const problem = invalidSetting(key, value.trim())
    if (problem) return NextResponse.json({ error: problem }, { status: 422 })

    if (key === 'synthesize_model' && value && !SYNTHESIZE_MODELS.some((m) => m.value === value)) {
      return NextResponse.json({ error: 'Choose one of the listed models.' }, { status: 422 })
    }

    updates.push({ key, value: value.trim() })
  }

  // Refuse before writing anything if a credential can't be encrypted
  if (updates.some((u) => isSecretKey(u.key) && u.value !== '') && !isSecretsConfigured()) {
    return NextResponse.json({ error: new SecretsNotConfiguredError().message }, { status: 503 })
  }

  for (const { key, value } of updates) {
    if (isSecretKey(key)) {
      if (value === '') await deleteSecretSetting(key)
      else await setSecretSetting(key, value)
    } else if (value === '') {
      // Empty string = remove the setting
      await db.delete(settings).where(eq(settings.key, key))
    } else {
      await db
        .insert(settings)
        .values({ key, value, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: settings.key,
          set: { value, updatedAt: new Date() },
        })
    }
  }

  // Try the new settings straight away, so a wrong key is caught here and not tomorrow
  const problems: { title: string; detail?: string }[] = []
  for (const type of new Set(updates.map((u) => sourceOf(u.key)))) {
    if (!type) continue
    try {
      const findings = await recheckSource(type)
      const worst = openProblem({ ranAt: '', trigger: 'manual', findings }, type)
      if (worst) problems.push({ title: worst.title, detail: worst.detail })
    } catch (error) {
      // The save worked; the check is a courtesy
      console.error('[settings] recheck failed:', error instanceof Error ? error.message : error)
    }
  }

  return NextResponse.json({ saved: updates.length, problems })
}
