import { isGranolaConfigured } from '@/lib/granola'
import { getIntakeAddress, linkedInForwardingSteps } from '@/lib/intake-email'

/** How an intake connection delivers inputs, used to group the Sources page */
export type ConnectionType = 'calls' | 'email' | 'work' | 'chat' | 'code'

export const CONNECTION_TYPE_LABELS: Record<ConnectionType, { label: string; blurb: string }> = {
  calls: { label: 'Call notes', blurb: 'Meeting notes from customer, sales and research calls.' },
  email: { label: 'Email', blurb: 'Mail forwarded or sent to your intake address.' },
  work: { label: 'Work tracking', blurb: 'Issues, comments and customer requests from your tracker.' },
  chat: { label: 'Chat', blurb: 'Team conversations.' },
  code: { label: 'Code', blurb: 'Developer feedback from repositories.' },
}

export interface SourceConnection {
  /** Element id on the Sources page */
  id: string
  type: ConnectionType
  name: string
  description: string
  status: 'connected' | 'not_configured' | 'planned'
  /** Values of inputs.source this connection writes, for counts */
  inputSources: string[]
  configKeys?: string[]
  setupSteps?: string[]
  /** Keep the setup steps visible once connected (for steps each user does themselves). */
  showStepsWhenConnected?: boolean
}

function appUrl(): string {
  return process.env.NEXT_PUBLIC_APP_URL || 'https://your-app.vercel.app'
}

/** Every connection that feeds inputs, other than RSS feeds (managed as rows). */
export async function getSourceConnections(): Promise<SourceConnection[]> {
  const hasLinear = !!(process.env.LINEAR_API_KEY && process.env.LINEAR_TEAM_ID)
  const hasLinearIntake = process.env.LINEAR_INTAKE_ENABLED === 'true' && hasLinear
  const hasResend = !!process.env.RESEND_API_KEY
  const hasGranola = await isGranolaConfigured()
  const intakeAddress = getIntakeAddress()

  return [
    {
      id: 'granola',
      type: 'calls',
      name: 'Granola',
      description: hasGranola
        ? 'Imports meeting notes (AI summary and your private notes) from the folders switched on below, every morning. Calls are linked to accounts by attendee email domain.'
        : 'Import Granola meeting notes (AI summary and your private notes) as inputs, so customer calls feed signals. Calls are linked to accounts by attendee email domain.',
      status: hasGranola ? 'connected' : 'not_configured',
      inputSources: ['granola'],
      configKeys: ['GRANOLA_API_KEY'],
      setupSteps: [
        'Granola API keys need a Business or Enterprise plan',
        'In the Granola desktop app, go to Settings \u2192 Connectors \u2192 API keys and create a key with the "Personal notes" scope',
        'Paste it below (stored encrypted), or set GRANOLA_API_KEY',
        'Switch on the folders to import (nothing is imported until you do)',
      ],
    },
    {
      id: 'email',
      type: 'email',
      name: 'Resend (Email Intake)',
      description: intakeAddress
        ? `Receive feedback via email webhook. Mail sent to ${intakeAddress} becomes an input.`
        : 'Receive feedback via email webhook. Inbound emails become inputs.',
      status: hasResend ? 'connected' : 'not_configured',
      inputSources: ['email'],
      configKeys: ['RESEND_API_KEY', 'RESEND_WEBHOOK_SECRET'],
      setupSteps: [
        'Add a domain in Resend (e.g., signals.yourdomain.com)',
        `Set up an inbound webhook pointing to ${appUrl()}/api/webhooks/resend`,
        'Add RESEND_API_KEY and RESEND_WEBHOOK_SECRET as environment variables',
        'Set INTAKE_EMAIL_ADDRESS to the address mail should go to (e.g., intake@signals.yourdomain.com), so setup steps can show it',
      ],
    },
    {
      id: 'linkedin',
      type: 'email',
      name: 'LinkedIn (Email Forwarding)',
      description: intakeAddress
        ? `Follow people on LinkedIn and forward their post notifications to ${intakeAddress}. Distill tags them as LinkedIn posts, with the post's link and date. Distill never visits LinkedIn itself.`
        : "Follow people on LinkedIn and forward their post notifications to Distill's intake address. Distill tags them as LinkedIn posts, with the post's link and date. Distill never visits LinkedIn itself.",
      status: hasResend ? 'connected' : 'not_configured',
      inputSources: ['linkedin'],
      configKeys: ['RESEND_API_KEY', 'INTAKE_EMAIL_ADDRESS'],
      setupSteps: linkedInForwardingSteps(intakeAddress),
      showStepsWhenConnected: true,
    },
    {
      id: 'linear',
      type: 'work',
      name: 'Linear',
      description:
        'Import new Linear issues, comments, customer requests, project updates, initiative updates, and documents as inputs for synthesis.',
      status: hasLinearIntake ? 'connected' : 'not_configured',
      inputSources: ['linear', 'linear-customer-request', 'linear-project-update', 'linear-initiative', 'linear-document'],
      configKeys: ['LINEAR_INTAKE_ENABLED'],
      setupSteps: [
        'First, set up Linear (Push) and Linear (Two-Way Sync) on the Integrations page',
        'Set LINEAR_INTAKE_ENABLED=true as an environment variable',
        'New Linear events will be ingested as inputs and AI-structured automatically',
      ],
    },
    {
      id: 'slack',
      type: 'chat',
      name: 'Slack',
      description: 'Forward messages from Slack channels as inputs. Surface signals from team conversations.',
      status: 'planned',
      inputSources: [],
    },
    {
      id: 'github',
      type: 'code',
      name: 'GitHub',
      description: 'Ingest issues and discussions as inputs. Detect signals from developer feedback.',
      status: 'planned',
      inputSources: [],
    },
  ]
}
