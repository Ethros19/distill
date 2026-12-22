/** The two weekly emails */
export const EDITIONS = ['newsletter', 'signals'] as const
export type Edition = (typeof EDITIONS)[number]

/** What one person can be set to get */
export const SUBSCRIPTIONS = [...EDITIONS, 'both'] as const
export type Subscription = (typeof SUBSCRIPTIONS)[number]

export const SUBSCRIPTION_INFO: Record<Subscription, { label: string; description: string }> = {
  newsletter: { label: 'Newsletter', description: 'Market news only. Safe to share with customers and followers' },
  signals: { label: 'Signals', description: 'Internal only. Includes calls, customer names and revenue' },
  both: { label: 'Both', description: 'Two separate emails. Internal only, because it includes Signals' },
}

/** Only an exact 'signals' or 'both' gets the private one. Anything unexpected gets the one that is safe to share. */
export function editionsFor(subscription: string): Edition[] {
  if (subscription === 'both') return ['newsletter', 'signals']
  return subscription === 'signals' ? ['signals'] : ['newsletter']
}
