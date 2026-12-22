export const dynamic = 'force-dynamic'

import Link from 'next/link'
import { inArray } from 'drizzle-orm'
import { db } from '@/lib/db'
import { settings } from '@/lib/schema'
import { getEmailConfig, getLinearConfig } from '@/lib/integration-config'
import { getLastReport } from '@/lib/source-doctor/run'
import { openProblem, type Finding } from '@/lib/source-doctor/types'
import { ConnectionSettingsForm, type SettingField } from './connection-settings-form'
import { ApiKeyForm } from './api-key-form'
import { ConnectionCard } from '../components/connection-card'

interface Integration {
  name: string
  /** Element id, so other pages can link straight to this card. */
  anchor?: string
  description: string
  status: 'connected' | 'not_configured' | 'planned'
  category: 'delivery' | 'ai' | 'tooling'
  problem?: Finding | null
  /** Settings that can be edited here */
  fields?: SettingField[]
  /** Current state of toggles, including ones set by environment variables */
  toggles?: Record<string, boolean>
  setupSteps?: string[]
  /** Keep the setup steps visible once connected (for steps each user does themselves). */
  showStepsWhenConnected?: boolean
}

async function getIntegrations(): Promise<Integration[]> {
  const [linear, email, report, keys] = await Promise.all([
    getLinearConfig(),
    getEmailConfig(),
    getLastReport(),
    db.select({ key: settings.key, value: settings.value }).from(settings).where(inArray(settings.key, ['llm_provider', 'api_key_anthropic', 'api_key_openai', 'ollama_base_url'])),
  ])
  const saved = Object.fromEntries(keys.map((r) => [r.key, r.value]))
  const llmProvider = saved.llm_provider || process.env.LLM_PROVIDER || 'anthropic'
  const hasAnthropic = Boolean(saved.api_key_anthropic || process.env.ANTHROPIC_API_KEY)
  const hasOpenAI = Boolean(saved.api_key_openai || process.env.OPENAI_API_KEY)
  const hasOllama = Boolean(saved.ollama_base_url || process.env.OLLAMA_BASE_URL)
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://your-app.vercel.app'

  return [
    {
      name: 'Linear',
      anchor: 'linear',
      description: `Shows Linear work that already covers a signal, and creates issues from signals. With a webhook, closing an issue resolves its signal${linear.configured && !linear.webhookSecret ? ' (no webhook secret yet, so this part is off)' : ''}.`,
      problem: openProblem(report, 'work'),
      status: linear.configured ? 'connected' : 'not_configured',
      category: 'delivery',
      setupSteps: [
        'In Linear \u2192 Settings \u2192 Account \u2192 Security & Access, create a personal API key and paste it below',
        'Find your team ID in Linear \u2192 Settings \u2192 Teams \u2192 your team (the UUID in the URL)',
        `For two-way sync, add a webhook in Linear \u2192 Settings \u2192 Administration \u2192 API (admins only) pointing to ${appUrl}/api/webhooks/linear, and paste its signing secret`,
        'Subscribe it to: Issues, Comments, Customer requests, Project updates, Initiative updates, Documents',
      ],
      fields: [
        { key: 'api_key_linear', label: 'API key', kind: 'secret', placeholder: 'lin_api_...' },
        { key: 'linear_team_id', label: 'Team ID', kind: 'text', placeholder: linear.teamId ?? undefined },
        { key: 'webhook_secret_linear', label: 'Webhook signing secret', kind: 'secret' },
        { key: 'linear_intake_enabled', label: 'Import new Linear activity as inputs', kind: 'toggle' },
      ],
      toggles: { linear_intake_enabled: linear.intakeEnabled },
    },
    {
      name: 'Email (Resend)',
      anchor: 'email',
      description:
        email.recipients.length > 0 && !email.from
          ? "Receives feedback by email. The digest can't be sent yet: it needs a sender address."
          : 'Receives feedback by email, and sends the digest when a scheduled synthesis runs.',
      problem: openProblem(report, 'email'),
      status: email.apiKey && email.webhookSecret ? 'connected' : 'not_configured',
      category: 'delivery',
      setupSteps: [
        'Add and verify a domain in Resend (e.g., signals.yourdomain.com), then create an API key with full access',
        `Add a webhook in Resend pointing to ${appUrl}/api/webhooks/resend for the email.received event, and paste its signing secret`,
      ],
      fields: [
        { key: 'api_key_resend', label: 'API key', kind: 'secret', placeholder: 're_...' },
        { key: 'webhook_secret_resend', label: 'Webhook signing secret', kind: 'secret', placeholder: 'whsec_...' },
        { key: 'intake_email_address', label: 'Intake address', kind: 'text', placeholder: email.intakeAddress ?? 'intake@signals.yourdomain.com' },
        { key: 'digest_from_address', label: 'Digest sender', kind: 'text', placeholder: email.from ?? 'Distill <signals@yourdomain.com>', hint: 'Must be on a domain verified in Resend.' },
        { key: 'digest_recipients', label: 'Digest recipients', kind: 'text', placeholder: email.recipients.join(', ') || 'you@company.com, team@company.com', hint: 'Separate addresses with commas.' },
      ],
    },
    {
      name: 'Anthropic Claude',
      description: `AI provider for structuring and synthesis.${llmProvider === 'anthropic' ? ' Currently active.' : ''}`,
      status: hasAnthropic ? 'connected' : 'not_configured',
      category: 'ai',
      setupSteps: ['Get an API key from console.anthropic.com', 'Choose Anthropic Claude above and paste the key'],
    },
    {
      name: 'OpenAI',
      description: `Alternative AI provider.${llmProvider === 'openai' ? ' Currently active.' : ''}`,
      status: hasOpenAI ? 'connected' : 'not_configured',
      category: 'ai',
      setupSteps: ['Get an API key from platform.openai.com/api-keys', 'Choose OpenAI above and paste the key'],
    },
    {
      name: 'Ollama',
      description: `Local AI provider for self-hosted LLMs.${llmProvider === 'ollama' ? ' Currently active.' : ''}`,
      status: hasOllama ? 'connected' : 'not_configured',
      category: 'ai',
      setupSteps: [
        'Install and run Ollama locally (ollama.com)',
        'Choose Ollama above and enter its address (default: http://localhost:11434)',
      ],
    },
    {
      name: 'MCP Server',
      description: 'Chat with your Distill data from Claude Desktop. Read-only access to signals, themes, and inputs.',
      status: 'connected',
      category: 'tooling',
      setupSteps: [
        'Run: cd mcp-server && npm install && npm run build',
        'Add to Claude Desktop config (see README for full JSON)',
        'Provides tools: get_signals, get_signal_detail, get_themes, search_inputs, get_synthesis_summary',
      ],
    },
  ]
}

const categoryLabels: Record<string, string> = {
  delivery: 'Delivery & Actions',
  ai: 'AI Providers',
  tooling: 'Tooling',
}

const categoryOrder = ['delivery', 'ai', 'tooling']

export default async function IntegrationsPage() {
  const integrations = await getIntegrations()
  const grouped = categoryOrder.map((cat) => ({
    category: cat,
    label: categoryLabels[cat],
    items: integrations.filter((i) => i.category === cat),
  }))

  const connectedCount = integrations.filter((i) => i.status === 'connected').length
  const totalConfigurable = integrations.filter((i) => i.status !== 'planned').length

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-display text-xl text-ink">Integrations</h2>
          <p className="mt-1 text-sm text-muted">
            {connectedCount} of {totalConfigurable} integrations connected
          </p>
        </div>
        <Link
          href="/dashboard"
          className="text-xs font-medium text-accent transition-colors hover:text-ink"
        >
          &larr; Back to dashboard
        </Link>
      </div>

      <div className="rounded-xl border border-edge bg-panel p-4 text-xs text-muted">
        Intake connections (Granola, email, LinkedIn, Linear) live on{' '}
        <Link href="/dashboard/sources" className="font-medium text-accent hover:text-ink">
          Sources
        </Link>
        , grouped by type with a source doctor that checks them.
      </div>

      {grouped.map((group) => (
        <div key={group.category}>
          <h3 className="mb-3 text-xs font-medium uppercase tracking-wider text-dim">
            {group.label}
          </h3>

          {group.category === 'ai' && (
            <div className="mb-2">
              <ApiKeyForm envProvider={process.env.LLM_PROVIDER || 'anthropic'} envModel={process.env.ANTHROPIC_SYNTHESIZE_MODEL || undefined} />
            </div>
          )}

          <div className="space-y-2">
            {group.items.map(({ fields, toggles, ...integration }) => (
              <ConnectionCard key={integration.name} {...integration}>
                {fields && <ConnectionSettingsForm fields={fields} toggles={toggles} />}
              </ConnectionCard>
            ))}
          </div>
        </div>
      ))}

      <div className="rounded-xl border border-dashed border-edge-dim bg-panel/50 p-4 text-center">
        <p className="text-xs text-muted">
          Keys saved here are encrypted and take priority over environment variables.{' '}
          <a
            href="https://github.com/Ethros19/distill#optional-integrations"
            target="_blank"
            rel="noopener noreferrer"
            className="text-accent hover:text-ink"
          >
            View full setup guide
          </a>
        </p>
      </div>
    </div>
  )
}
