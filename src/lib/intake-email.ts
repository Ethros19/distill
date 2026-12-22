// The address this Distill instance receives email on, and the steps for
// forwarding LinkedIn's notification emails to it. Shared by the setup
// checklist, the Integrations page and the docs so they never disagree.

/** LinkedIn's sender for "X posted" notifications. */
export const LINKEDIN_NOTIFICATION_SENDER = 'notifications-noreply@linkedin.com'
/** LinkedIn's sender for newsletter issues ("X via LinkedIn"). */
export const LINKEDIN_NEWSLETTER_SENDER = 'newsletters-noreply@linkedin.com'
/**
 * The From filter for forwarding. Two senders only, never all of linkedin.com,
 * so sign-in codes and LinkedIn messages stay in the user's inbox.
 */
export const LINKEDIN_FORWARDING_FILTER = `${LINKEDIN_NOTIFICATION_SENDER} OR ${LINKEDIN_NEWSLETTER_SENDER}`

const EMAIL_REGEX = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/

/**
 * The inbound address, or null when it isn't set or isn't a plain address.
 * Accepts a "Name <addr>" form and returns the addr.
 */
export function parseIntakeAddress(raw: string | null | undefined): string | null {
  const value = raw?.trim()
  if (!value) return null
  const bracketed = value.match(/<([^>]+)>/)
  const address = (bracketed ? bracketed[1] : value).trim().toLowerCase()
  return EMAIL_REGEX.test(address) ? address : null
}

/**
 * Step-by-step setup for forwarding LinkedIn notifications into Distill.
 * With no configured address, the steps say where to add one.
 */
export function linkedInForwardingSteps(address: string | null): string[] {
  const to = address ?? 'your Distill intake address'
  const steps: string[] = []

  if (!address) {
    steps.push(
      'First, set up Resend (Email Intake) above, then add the address it receives on (e.g., intake@signals.yourdomain.com) on the Integrations page so it shows here',
    )
  }

  steps.push(
    'On LinkedIn, open the profile of each person you want to follow, click the bell, and choose All posts. For a newsletter, click Subscribe on it',
    'In LinkedIn → Settings & Privacy → Notifications, make sure email is on for posts from people you follow',
    `In Gmail → Settings → Forwarding and POP/IMAP, click Add a forwarding address and enter ${to}`,
    'Gmail sends a confirmation code to that address. It appears in Distill under Inputs as a "Gmail Forwarding Confirmation" email: copy the code from it into Gmail',
    `Create a Gmail filter with From: ${LINKEDIN_FORWARDING_FILTER}, then choose Forward it to ${to}. Filtering on those two senders keeps sign-in codes and LinkedIn messages out of Distill`,
    `Using Fastmail, Outlook or another mail app? Make a rule for mail from those same two senders that sends a copy to ${to}`,
    `Optional: to backfill, forward past LinkedIn post notifications to ${to} by hand, one at a time or many at once as attachments. The filter only catches new mail`,
  )

  return steps
}
