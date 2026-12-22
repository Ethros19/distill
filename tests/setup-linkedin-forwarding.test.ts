import { describe, it, expect, vi, afterEach } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

// The checklist module also exports its DB query; keep the DB out of these tests.
vi.mock('@/lib/db', () => ({ db: {} }))
vi.mock('@/lib/granola', () => ({ isGranolaConfigured: async () => false }))

import {
  LINKEDIN_FORWARDING_FILTER,
  LINKEDIN_NEWSLETTER_SENDER,
  LINKEDIN_NOTIFICATION_SENDER,
  getIntakeAddress,
  linkedInForwardingSteps,
} from '@/lib/intake-email'
import {
  SetupChecklist,
  getSetupSteps,
  isSetupComplete,
  type SetupStatus,
} from '@/app/dashboard/components/setup-checklist'
import { getSourceConnections } from '@/lib/source-connections'
import { ConnectionCard } from '@/app/dashboard/components/connection-card'

const ADDRESS = 'intake@signals.example.com'

const allRequiredDone: SetupStatus = {
  hasStreams: true,
  hasProductContext: true,
  hasInputs: true,
  hasFeeds: true,
  hasSynthesis: true,
  hasLinkedIn: false,
}

afterEach(() => {
  vi.unstubAllEnvs()
})

// ---------------------------------------------------------------------------
// getIntakeAddress
// ---------------------------------------------------------------------------

describe('getIntakeAddress', () => {
  it('reads INTAKE_EMAIL_ADDRESS', () => {
    expect(getIntakeAddress({ INTAKE_EMAIL_ADDRESS: ADDRESS })).toBe(ADDRESS)
  })

  it('accepts a "Name <address>" form and normalises case and spaces', () => {
    expect(getIntakeAddress({ INTAKE_EMAIL_ADDRESS: ' Distill <Intake@Signals.Example.com> ' })).toBe(ADDRESS)
  })

  it('returns null when unset, blank or not an address', () => {
    expect(getIntakeAddress({})).toBeNull()
    expect(getIntakeAddress({ INTAKE_EMAIL_ADDRESS: '  ' })).toBeNull()
    expect(getIntakeAddress({ INTAKE_EMAIL_ADDRESS: 'intake' })).toBeNull()
    expect(getIntakeAddress({ INTAKE_EMAIL_ADDRESS: 'a b@example.com' })).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// linkedInForwardingSteps
// ---------------------------------------------------------------------------

describe('linkedInForwardingSteps', () => {
  it('walks through LinkedIn, Gmail forwarding and the one-sender filter, with the address filled in', () => {
    const steps = linkedInForwardingSteps(ADDRESS)
    const text = steps.join('\n')

    expect(text).toMatch(/bell.*All posts/)
    expect(text).toMatch(/Settings & Privacy.*Notifications/)
    expect(text).toMatch(/Forwarding and POP\/IMAP.*Add a forwarding address/)
    expect(text).toMatch(/confirmation code/)
    expect(text).toContain(`From: ${LINKEDIN_FORWARDING_FILTER}`)
    expect(LINKEDIN_FORWARDING_FILTER).toBe(`${LINKEDIN_NOTIFICATION_SENDER} OR ${LINKEDIN_NEWSLETTER_SENDER}`)
    expect(text).toMatch(/Fastmail, Outlook or another mail app/)
    expect(text).toContain(`Forward it to ${ADDRESS}`)
    expect(text).not.toContain('INTAKE_EMAIL_ADDRESS')
  })

  it('orders the steps so forwarding is verified before the filter uses it', () => {
    const steps = linkedInForwardingSteps(ADDRESS)
    const addForward = steps.findIndex((s) => s.includes('Add a forwarding address'))
    const confirm = steps.findIndex((s) => s.includes('confirmation code'))
    const filter = steps.findIndex((s) => s.includes(LINKEDIN_NOTIFICATION_SENDER))
    expect(addForward).toBeLessThan(confirm)
    expect(confirm).toBeLessThan(filter)
  })

  it('never filters on the whole linkedin.com domain', () => {
    const text = linkedInForwardingSteps(ADDRESS).join('\n')
    expect(text).not.toMatch(/From:\s*@?linkedin\.com/)
    expect(text).not.toMatch(/security-noreply|messages-noreply/)
  })

  it('without a configured address, starts by saying which variable to set', () => {
    const steps = linkedInForwardingSteps(null)
    expect(steps[0]).toContain('INTAKE_EMAIL_ADDRESS')
    expect(steps.join('\n')).toContain('your Distill intake address')
  })
})

// ---------------------------------------------------------------------------
// Setup checklist
// ---------------------------------------------------------------------------

describe('setup checklist LinkedIn step', () => {
  it('is an optional step linking to the forwarding steps', () => {
    const step = getSetupSteps(ADDRESS).find((s) => s.key === 'hasLinkedIn')
    expect(step).toMatchObject({
      optional: true,
      number: null,
      href: '/dashboard/sources#linkedin',
    })
    expect(step?.description).toContain(ADDRESS)
  })

  it('keeps the five required steps numbered 1 to 5', () => {
    const numbers = getSetupSteps(null)
      .filter((s) => !s.optional)
      .map((s) => s.number)
    expect(numbers).toEqual([1, 2, 3, 4, 5])
  })

  it('does not hold setup open when LinkedIn is skipped', () => {
    expect(isSetupComplete(allRequiredDone)).toBe(true)
    expect(isSetupComplete({ ...allRequiredDone, hasSynthesis: false, hasLinkedIn: true })).toBe(false)
  })

  it('renders the step with the instance address and counts only required steps', () => {
    const html = renderToStaticMarkup(
      createElement(SetupChecklist, {
        status: { ...allRequiredDone, hasFeeds: false, hasSynthesis: false },
        intakeAddress: ADDRESS,
      }),
    )
    expect(html).toContain('Forward LinkedIn posts')
    expect(html).toContain('Optional')
    expect(html).toContain(ADDRESS)
    expect(html).toContain('href="/dashboard/sources#linkedin"')
    expect(html).toContain('>3/5<')
  })

  it('shows the step as done once a LinkedIn input exists', () => {
    const html = renderToStaticMarkup(
      createElement(SetupChecklist, {
        status: { ...allRequiredDone, hasSynthesis: false, hasLinkedIn: true },
        intakeAddress: ADDRESS,
      }),
    )
    expect(html).toContain('Forward LinkedIn posts')
    // Done steps hide their description and the Optional tag.
    expect(html).not.toContain(`forward them to ${ADDRESS}`)
    expect(html).not.toContain('Optional')
  })

  it('reads the address from the environment by default', () => {
    vi.stubEnv('INTAKE_EMAIL_ADDRESS', ADDRESS)
    const html = renderToStaticMarkup(
      createElement(SetupChecklist, { status: { ...allRequiredDone, hasSynthesis: false } }),
    )
    expect(html).toContain(ADDRESS)
  })
})

// ---------------------------------------------------------------------------
// Integrations page
// ---------------------------------------------------------------------------

async function renderLinkedInCard(): Promise<string> {
  const card = (await getSourceConnections()).find((c) => c.id === 'linkedin')!
  return renderToStaticMarkup(createElement(ConnectionCard, { ...card, anchor: card.id }))
}

describe('Sources page LinkedIn card', () => {
  it('shows the forwarding steps with the configured address, even once Resend is connected', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_test')
    vi.stubEnv('INTAKE_EMAIL_ADDRESS', ADDRESS)
    const html = await renderLinkedInCard()

    expect(html).toContain('id="linkedin"')
    expect(html).toContain('LinkedIn (Email Forwarding)')
    expect(html).toContain(`Forward it to ${ADDRESS}`)
    expect(html).toContain(LINKEDIN_NOTIFICATION_SENDER)
  })

  it('names the variable to set when no address is configured', async () => {
    vi.stubEnv('RESEND_API_KEY', '')
    vi.stubEnv('INTAKE_EMAIL_ADDRESS', '')
    const html = await renderLinkedInCard()
    expect(html).toContain('LinkedIn (Email Forwarding)')
    expect(html).toContain('set INTAKE_EMAIL_ADDRESS')
  })
})
