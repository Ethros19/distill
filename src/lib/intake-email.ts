// The address this Distill instance receives email on, and the steps for
// forwarding LinkedIn's notification emails to it. Shared by the setup
// checklist, the Integrations page and the docs so they never disagree.

/** LinkedIn's sender for "X posted" notifications. Forwarding filters match this one sender. */
export const LINKEDIN_NOTIFICATION_SENDER = 'notifications-noreply@linkedin.com'

const EMAIL_REGEX = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/

/**
 * The inbound address set in INTAKE_EMAIL_ADDRESS, or null when it isn't set
 * or isn't a plain address. Accepts a "Name <addr>" form and returns the addr.
 */
export function getIntakeAddress(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const raw = env.INTAKE_EMAIL_ADDRESS?.trim()
  if (!raw) return null
  const bracketed = raw.match(/<([^>]+)>/)
  const address = (bracketed ? bracketed[1] : raw).trim().toLowerCase()
  return EMAIL_REGEX.test(address) ? address : null
}

/**
 * Step-by-step setup for forwarding LinkedIn notifications into Distill.
 * With no configured address, the steps name the env var to set instead.
 */
export function linkedInForwardingSteps(address: string | null): string[] {
  const to = address ?? 'your Distill intake address'
  const steps: string[] = []

  if (!address) {
    steps.push(
      'First, set up Resend (Email Intake) above, then set INTAKE_EMAIL_ADDRESS to the address it receives on (e.g., intake@signals.yourdomain.com) so it shows here',
    )
  }

  steps.push(
    'On LinkedIn, open the profile of each person you want to follow, click the bell, and choose All posts',
    'In LinkedIn → Settings & Privacy → Notifications, make sure email is on for posts from people you follow',
    `In Gmail → Settings → Forwarding and POP/IMAP, click Add a forwarding address and enter ${to}`,
    'Gmail sends a confirmation code to that address. It appears in Distill under Inputs as a "Gmail Forwarding Confirmation" email: copy the code from it into Gmail',
    `Create a Gmail filter with From: ${LINKEDIN_NOTIFICATION_SENDER}, then choose Forward it to ${to}. Filtering on that one sender keeps sign-in codes and LinkedIn messages out of Distill`,
    `Optional: to backfill, forward past LinkedIn post notifications to ${to} by hand. The filter only catches new mail`,
  )

  return steps
}
