/** The two weekly emails. Signals goes to people in Distill; the newsletter's readers are a list in Resend. */
export const EDITIONS = ['newsletter', 'signals'] as const
export type Edition = (typeof EDITIONS)[number]

export const EDITION_INFO: Record<Edition, { label: string; description: string }> = {
  newsletter: { label: 'Newsletter', description: 'Market news only. Safe to share with customers and followers' },
  signals: { label: 'Signals', description: 'Internal only. Includes calls, customer names and revenue' },
}
