export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import { count, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { inputs, settings } from '@/lib/schema'
import { getWorkspaceProfile } from '@/lib/company-config'
import { getLLMProviderAsync } from '@/lib/llm/provider-factory'
import { getStreams } from '@/lib/stream-config'
import { SetupFlow } from './setup-flow'

export const metadata: Metadata = { title: 'Setup | Distill' }

export default async function SetupPage() {
  const [profile, streams, [savedRow], [{ value: inputCount }], aiReady] = await Promise.all([
    getWorkspaceProfile(),
    getStreams(),
    db.select({ key: settings.key }).from(settings).where(eq(settings.key, 'stream_config')),
    db.select({ value: count() }).from(inputs),
    getLLMProviderAsync().then(
      () => true,
      () => false,
    ),
  ])

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h2 className="font-display text-xl text-ink">Set up Distill for your company</h2>
        <p className="mt-1 text-sm text-dim">Works for any industry. It takes a few minutes, and you can change everything later.</p>
      </div>
      <SetupFlow
        aiProvider={process.env.LLM_PROVIDER || 'anthropic'}
        aiReady={aiReady}
        initialName={profile.companyName ?? ''}
        initialDescription={profile.productContext ?? ''}
        savedStreams={savedRow ? streams : null}
        inputCount={inputCount}
      />
    </div>
  )
}
