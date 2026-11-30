// ---------------------------------------------------------------------------
// Revenue display. Kept apart from accounts.ts so client components can format
// money without pulling in the server-side account matching code.
// ---------------------------------------------------------------------------

/** ISO currency code used to display revenue. Set REVENUE_CURRENCY to change. */
export function revenueCurrency(): string {
  const code = (process.env.REVENUE_CURRENCY || 'USD').trim().toUpperCase()
  return /^[A-Z]{3}$/.test(code) ? code : 'USD'
}

/** Compact money string: 120000 → "$120K", 1500000 → "$1.5M". */
export function formatRevenue(amount: number | null | undefined, currency = revenueCurrency()): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '—'
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      notation: 'compact',
      minimumFractionDigits: 0,
      maximumFractionDigits: amount >= 1_000 ? 1 : 0,
    }).format(amount)
  } catch {
    return `${currency} ${Math.round(amount).toLocaleString('en-US')}`
  }
}
