export const dynamic = 'force-dynamic'

import { asc, count, gt, isNotNull } from 'drizzle-orm'
import { db } from '@/lib/db'
import { accounts, inputs, signals } from '@/lib/schema'
import { revenueCurrency } from '@/lib/accounts'
import { AccountsClient } from './components/AccountsClient'

export const metadata = { title: 'Accounts | Distill' }

export default async function AccountsPage() {
  const [rows, inputCounts, [{ totalInputs }], [{ weightedSignals }]] = await Promise.all([
    db.select().from(accounts).orderBy(asc(accounts.name)),
    db
      .select({ accountId: inputs.accountId, inputCount: count() })
      .from(inputs)
      .where(isNotNull(inputs.accountId))
      .groupBy(inputs.accountId),
    db.select({ totalInputs: count() }).from(inputs),
    db.select({ weightedSignals: count() }).from(signals).where(gt(signals.accountCount, 0)),
  ])

  const countById = new Map(inputCounts.map((c) => [c.accountId, Number(c.inputCount)]))
  const linkedInputs = inputCounts.reduce((sum, c) => sum + Number(c.inputCount), 0)

  return (
    <div className="space-y-6">
      <AccountsClient
        accounts={rows.map((a) => ({
          id: a.id,
          name: a.name,
          domains: a.domains ?? [],
          arr: a.arr,
          tier: a.tier,
          notes: a.notes,
          inputCount: countById.get(a.id) ?? 0,
        }))}
        currency={revenueCurrency()}
        linkedInputs={linkedInputs}
        totalInputs={Number(totalInputs)}
        weightedSignals={Number(weightedSignals)}
      />
    </div>
  )
}
