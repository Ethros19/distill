import Link from 'next/link'
import { db } from '@/lib/db'
import { settings, inputs, feedSources, syntheses } from '@/lib/schema'
import { eq, count } from 'drizzle-orm'
import { getIntakeAddress } from '@/lib/intake-email'

export interface SetupStatus {
  hasStreams: boolean
  hasProductContext: boolean
  hasInputs: boolean
  hasFeeds: boolean
  hasSynthesis: boolean
  hasLinkedIn: boolean
}

export async function getSetupStatus(): Promise<SetupStatus> {
  const [streamRow, contextRow, inputCount, feedCount, synthesisCount, linkedInCount] =
    await Promise.all([
      db
        .select({ value: settings.value })
        .from(settings)
        .where(eq(settings.key, 'stream_config'))
        .then((rows) => rows[0]),
      db
        .select({ value: settings.value })
        .from(settings)
        .where(eq(settings.key, 'product_context'))
        .then((rows) => rows[0]),
      db
        .select({ value: count() })
        .from(inputs)
        .then((rows) => rows[0].value),
      db
        .select({ value: count() })
        .from(feedSources)
        .then((rows) => rows[0].value),
      db
        .select({ value: count() })
        .from(syntheses)
        .then((rows) => rows[0].value),
      db
        .select({ value: count() })
        .from(inputs)
        .where(eq(inputs.source, 'linkedin'))
        .then((rows) => rows[0].value),
    ])

  return {
    hasStreams: !!streamRow?.value,
    hasProductContext: !!(contextRow?.value && contextRow.value.trim().length > 0),
    hasInputs: inputCount > 0,
    hasFeeds: feedCount > 0,
    hasSynthesis: synthesisCount > 0,
    hasLinkedIn: linkedInCount > 0,
  }
}

/** Setup is complete when every required step is done. Optional steps never hold it open. */
export function isSetupComplete(status: SetupStatus): boolean {
  return getSetupSteps(null)
    .filter((s) => !s.optional)
    .every((s) => status[s.key])
}

export interface SetupStep {
  key: keyof SetupStatus
  /** Shown in the step's circle. Optional steps have none. */
  number: number | null
  title: string
  description: string
  action: string
  href: string
  /** Optional steps don't count toward progress or completion. */
  optional?: boolean
}

export function getSetupSteps(intakeAddress: string | null): SetupStep[] {
  return [
    {
      key: 'hasStreams',
      number: 1,
      title: 'Configure your streams',
      description:
        'Streams are your intelligence categories — define them to match your domain, or use the defaults.',
      action: 'Set up streams',
      href: '/dashboard/settings',
    },
    {
      key: 'hasProductContext',
      number: 2,
      title: 'Describe your product',
      description:
        'Product context helps the AI distinguish existing features from new requests during synthesis.',
      action: 'Add context',
      href: '/dashboard/settings',
    },
    {
      key: 'hasInputs',
      number: 3,
      title: 'Add your first input',
      description:
        'Paste a customer quote, support ticket, or observation. This is what Distill analyzes.',
      action: 'Paste feedback',
      href: '/dashboard/inputs',
    },
    {
      key: 'hasFeeds',
      number: 4,
      title: 'Set up RSS feeds',
      description:
        'Add news and industry feeds for continuous signal ingestion. Seed sample feeds to get started fast.',
      action: 'Add sources',
      href: '/dashboard/sources',
    },
    {
      key: 'hasLinkedIn',
      number: null,
      title: 'Forward LinkedIn posts',
      description: intakeAddress
        ? `Get people's LinkedIn posts by email and forward them to ${intakeAddress}. Distill never visits LinkedIn itself.`
        : "Get people's LinkedIn posts by email and forward them to your Distill intake address. Distill never visits LinkedIn itself.",
      action: 'See steps',
      href: '/dashboard/integrations#linkedin',
      optional: true,
    },
    {
      key: 'hasSynthesis',
      number: 5,
      title: 'Run your first synthesis',
      description:
        'Synthesis analyzes your inputs and surfaces signals, themes, and patterns across streams.',
      action: 'Run synthesis',
      href: '/dashboard',
    },
  ]
}

function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
      <path
        d="M3 7.5L5.5 10L11 4"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function OptionalIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
      <path d="M2 5H8M5 2V8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

function ArrowIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
      <path
        d="M2.5 6H9.5M9.5 6L6.5 3M9.5 6L6.5 9"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function SetupChecklist({
  status,
  intakeAddress = getIntakeAddress(),
}: {
  status: SetupStatus
  intakeAddress?: string | null
}) {
  const steps = getSetupSteps(intakeAddress)
  const required = steps.filter((s) => !s.optional)
  const doneCount = required.filter((s) => status[s.key]).length
  const nextStep = required.find((s) => !status[s.key])

  return (
    <div className="rounded-xl border border-edge bg-panel p-6">
      <div className="mb-5">
        <h2 className="font-display text-lg text-ink">Get started with Distill</h2>
        <p className="mt-1 text-sm text-dim">
          Complete these steps to set up your intelligence system.
        </p>
        <div className="mt-3 flex items-center gap-3">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-panel-alt">
            <div
              className="h-full rounded-full bg-accent transition-all duration-500"
              style={{ width: `${(doneCount / required.length) * 100}%` }}
            />
          </div>
          <span className="text-xs font-medium text-dim">
            {doneCount}/{required.length}
          </span>
        </div>
      </div>

      <ol className="space-y-1">
        {steps.map((step) => {
          const done = status[step.key]
          const isNext = step === nextStep

          return (
            <li key={step.key}>
              <Link
                href={step.href}
                className={`group flex items-start gap-3 rounded-lg px-3 py-3 transition-colors ${
                  isNext
                    ? 'bg-accent/5 hover:bg-accent/10'
                    : done
                      ? 'opacity-60 hover:opacity-80'
                      : 'hover:bg-panel-alt/50'
                }`}
              >
                <span
                  className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-medium ${
                    done
                      ? 'bg-sig-low/15 text-sig-low'
                      : isNext
                        ? 'bg-accent text-white'
                        : 'bg-panel-alt text-muted'
                  }`}
                >
                  {done ? <CheckIcon /> : (step.number ?? <OptionalIcon />)}
                </span>
                <div className="flex-1 min-w-0">
                  <p
                    className={`text-sm font-medium ${
                      done ? 'text-dim line-through decoration-dim/30' : 'text-ink'
                    }`}
                  >
                    {step.title}
                    {step.optional && !done && (
                      <span className="ml-2 rounded bg-panel-alt px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted">
                        Optional
                      </span>
                    )}
                  </p>
                  {!done && (
                    <p className="mt-0.5 text-xs text-muted">{step.description}</p>
                  )}
                </div>
                {!done && (
                  <span
                    className={`mt-0.5 flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                      isNext
                        ? 'bg-accent text-white'
                        : 'text-muted group-hover:text-dim'
                    }`}
                  >
                    {step.action}
                    <ArrowIcon />
                  </span>
                )}
              </Link>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
